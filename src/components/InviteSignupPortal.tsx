import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  PlusCircle,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  fetchSignupInvite,
  registerWithSignupInvite,
} from '../services/ledgerService';
import {
  GeneratedAgentCredentials,
  SignupInvite,
  UserAccount,
} from '../types';
import { getCurrentCycleMonth } from '../utils/cycleUtils';
import { getUserRoleTheme } from '../utils/roleTheme';
import { AgentFormModal } from './AgentFormModal';
import { CerebusLoader } from './CerebusLoader';

interface SubmittedReceipt {
  agentId: string;
  agentCode: string;
  fullName: string;
  cycleMonth: string;
  isLateAfterCutoff: boolean;
  credentials?: GeneratedAgentCredentials | null;
}

export function InviteSignupPortal() {
  const [submittedReceipt, setSubmittedReceipt] =
    useState<SubmittedReceipt | null>(null);
  const [formResetKey, setFormResetKey] = useState(0);
  const [copiedField, setCopiedField] = useState<string>('');

  const inviteParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteId = params.get('invite')?.trim() || '';
    const modeParam = params.get('mode')?.trim() || '';
    const legacySignup = params.get('signup')?.trim() || '';
    const tl = params.get('tl')?.trim() || '';
    const area = params.get('area')?.trim() || '';
    const rawCycle = params.get('cycle')?.trim() || '';
    const cycle = /^\d{6}$/.test(rawCycle) ? rawCycle : getCurrentCycleMonth();
    const isGenericSignup =
      modeParam === 'signup' || legacySignup === 'agent';
    return { inviteId, isGenericSignup, tl, area, cycle };
  }, []);

  const [inviteLoading, setInviteLoading] = useState(
    Boolean(inviteParams.inviteId),
  );
  const [invite, setInvite] = useState<SignupInvite | null>(null);
  const [inviteError, setInviteError] = useState('');

  // Staff role signup form state (for super_user, admin, team_leader)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submittingStaff, setSubmittingStaff] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [registeredAccount, setRegisteredAccount] =
    useState<UserAccount | null>(null);

  useEffect(() => {
    if (!inviteParams.inviteId) {
      if (!inviteParams.isGenericSignup) {
        setInviteError(
          'Missing or invalid signup invitation link. Please ask a Cerebus administrator for a valid signup link.',
        );
      }
      setInviteLoading(false);
      return;
    }

    let active = true;
    setInviteLoading(true);
    setInviteError('');

    void fetchSignupInvite(inviteParams.inviteId)
      .then((found) => {
        if (!active) return;
        if (!found) {
          setInviteError(
            'This signup invitation link was not found or has been removed.',
          );
          setInvite(null);
        } else if (
          !found.active ||
          (found.maxUses > 0 && found.usedCount >= found.maxUses)
        ) {
          setInviteError(
            'This signup invitation link has expired, been revoked, or reached its maximum number of signups.',
          );
          setInvite(null);
        } else {
          setInvite(found);
          if (found.role === 'team_leader' && found.teamLeaderName) {
            setFullName(found.teamLeaderName);
          }
        }
        setInviteLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setInviteError(
          err instanceof Error
            ? err.message
            : 'Unable to validate this signup link.',
        );
        setInviteLoading(false);
      });

    return () => {
      active = false;
    };
  }, [inviteParams.inviteId, inviteParams.isGenericSignup]);

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(''), 2200);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const portalLoginUrl = window.location.origin;

  const handleStaffPasswordSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    setStaffError('');

    if (!fullName.trim()) {
      setStaffError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setStaffError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setStaffError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setStaffError('Passwords do not match.');
      return;
    }

    setSubmittingStaff(true);
    try {
      const account = await registerWithSignupInvite({
        invite,
        displayName: fullName.trim(),
        email: email.trim(),
        password,
        method: 'password',
      });
      setRegisteredAccount(account);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        setStaffError(
          'An account with this email already exists. Use "Continue with Google" if it is a Google account, or ask a Super User to update your existing account role in Team Access.',
        );
      } else {
        setStaffError(
          err instanceof Error
            ? err.message
            : 'Unable to complete account signup.',
        );
      }
    } finally {
      setSubmittingStaff(false);
    }
  };

  const handleStaffGoogleSignup = async () => {
    if (!invite) return;
    setStaffError('');
    setSubmittingStaff(true);
    try {
      const account = await registerWithSignupInvite({
        invite,
        displayName: fullName.trim(),
        email: '',
        method: 'google',
      });
      setRegisteredAccount(account);
    } catch (err) {
      setStaffError(
        err instanceof Error
          ? err.message
          : 'Unable to sign up with Google.',
      );
    } finally {
      setSubmittingStaff(false);
    }
  };

  const isStaffInvite =
    invite !== null &&
    (invite.role === 'super_user' ||
      invite.role === 'admin' ||
      invite.role === 'team_leader');

  const roleTheme = invite ? getUserRoleTheme(invite.role) : null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Minimal Branded Header */}
      <header className="w-full border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/image_3b1feb10.png"
              alt="Cerebus Cyber Forensics"
              referrerPolicy="no-referrer"
              className="h-9 w-auto object-contain shrink-0 cerebus-brand-logo"
            />
            <span className="hidden sm:inline-block h-5 w-px bg-slate-200" />
            <span className="hidden sm:inline text-xs font-medium text-slate-600 truncate">
              {isStaffInvite
                ? `${roleTheme?.label || 'Staff'} Account Invitation`
                : 'Portal Onboarding'}
            </span>
          </div>
          {roleTheme && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border ${roleTheme.rowAccent}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${roleTheme.dotBg}`} />
              <span>Role: {roleTheme.label}</span>
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-8">
        {inviteLoading ? (
          <CerebusLoader label="Validating Signup Invitation Link..." />
        ) : inviteError ? (
          <div className="max-w-md mx-auto mt-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 text-center">
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-slate-900">
                Signup Link Unavailable
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {inviteError}
              </p>
            </div>
            <a
              href={portalLoginUrl}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors"
            >
              <span>Go to Sign In</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        ) : registeredAccount ? (
          <div className="max-w-lg mx-auto mt-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">
                  Account Ready · {getUserRoleTheme(registeredAccount.role).label}
                </h1>
                <p className="text-sm text-slate-600">
                  Your Cerebus account has been created and assigned the{' '}
                  <span className="font-semibold text-slate-900">
                    {getUserRoleTheme(registeredAccount.role).label}
                  </span>{' '}
                  role from this signup link.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-500 block">Name</span>
                <span className="font-semibold text-slate-900 text-sm">
                  {registeredAccount.displayName}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Email</span>
                <span className="font-mono text-slate-900 break-all">
                  {registeredAccount.email}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Assigned Role</span>
                <span
                  className={`inline-flex items-center gap-1.5 mt-0.5 px-2 py-0.5 text-xs font-semibold rounded border ${getUserRoleTheme(registeredAccount.role).rowAccent}`}
                >
                  {getUserRoleTheme(registeredAccount.role).label}
                </span>
              </div>
              {registeredAccount.teamLeaderName && (
                <div>
                  <span className="text-slate-500 block">Team Scope</span>
                  <span className="font-semibold text-slate-900 text-sm">
                    {registeredAccount.teamLeaderName}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  window.location.href = portalLoginUrl;
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
              >
                <span>Open Cerebus Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : isStaffInvite && invite ? (
          <div className="max-w-lg mx-auto mt-4 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="bg-[#0B1120] text-white px-6 py-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300">
                  <ShieldCheck className="w-4 h-4 text-blue-400" />
                  <span>Cerebus Role Invitation</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold rounded border ${roleTheme!.rowAccent}`}
                >
                  {roleTheme!.label}
                </span>
              </div>
              <h1 className="text-xl font-bold text-white">
                Create Your {roleTheme!.label} Account
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                Signing up with this invitation link automatically grants you{' '}
                <span className="font-semibold text-white">
                  {roleTheme!.label}
                </span>{' '}
                access
                {invite.teamLeaderName
                  ? ` scoped to Team Lead "${invite.teamLeaderName}"`
                  : ''}
                .
              </p>
            </div>

            <div className="p-6 space-y-5">
              {staffError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {staffError}
                </div>
              )}

              <button
                type="button"
                disabled={submittingStaff}
                onClick={() => void handleStaffGoogleSignup()}
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                  Or create with email &amp; password
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <form onSubmit={handleStaffPasswordSignup} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name <span className="text-red-600">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Thulani Sikhosana"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Work Email Address <span className="text-red-600">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      maxLength={200}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@cerebus.co.za"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Password <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        className="w-full pl-9 pr-9 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={
                          showPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Confirm Password <span className="text-red-600">*</span>
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingStaff}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  <span>
                    {submittingStaff
                      ? 'Creating Account...'
                      : `Sign Up as ${roleTheme!.label}`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        ) : submittedReceipt ? (
          <div className="max-w-xl mx-auto mt-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">
                  Agent Registration Submitted
                </h1>
                <p className="text-sm text-slate-600">
                  Your onboarding profile and compliance documents have been recorded and sent directly to the Cerebus Admin Dashboard with the Agent role.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-500 block">Agent Name</span>
                <span className="font-semibold text-slate-900 text-sm">
                  {submittedReceipt.fullName}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Cerebus Agent Code</span>
                <span className="font-mono font-semibold text-slate-900 text-sm">
                  {submittedReceipt.agentCode}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Assigned Role</span>
                <span className="font-semibold text-emerald-800">Agent</span>
              </div>
              <div>
                <span className="text-slate-500 block">Banking Status</span>
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  Banking Confirmed
                </span>
              </div>
            </div>

            {submittedReceipt.credentials && (
              <div className="bg-[#0B1120] text-white rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <KeyRound className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        Your Agent Portal Login Credentials
                      </h2>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Save these details now to log in later and confirm or update your banking details.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue(
                        'all',
                        `Portal URL: ${portalLoginUrl}\nUser Login: ${submittedReceipt.credentials?.loginUsername}\nTemp Password: ${submittedReceipt.credentials?.tempPassword}`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#1420D8] rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedField === 'all' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy All</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-slate-400 block">User Login</span>
                      <span className="font-mono font-semibold text-sm text-white break-all">
                        {submittedReceipt.credentials.loginUsername}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void copyValue(
                          'login',
                          submittedReceipt.credentials!.loginUsername,
                        )
                      }
                      aria-label="Copy User Login"
                      className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer shrink-0"
                    >
                      {copiedField === 'login' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-slate-400 block">
                        Temporary Password
                      </span>
                      <span className="font-mono font-semibold text-sm text-amber-300 break-all">
                        {submittedReceipt.credentials.tempPassword}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void copyValue(
                          'password',
                          submittedReceipt.credentials!.tempPassword,
                        )
                      }
                      aria-label="Copy Temporary Password"
                      className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer shrink-0"
                    >
                      {copiedField === 'password' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-slate-300 flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                  <span className="truncate">
                    Portal URL:{' '}
                    <span className="font-mono text-white">{portalLoginUrl}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyValue('url', portalLoginUrl)}
                    className="text-blue-300 hover:text-white font-medium cursor-pointer shrink-0"
                  >
                    {copiedField === 'url' ? 'Copied URL' : 'Copy URL'}
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 flex justify-end">
              {(!invite || invite.maxUses === 0 || invite.usedCount + 1 < invite.maxUses) ? (
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedReceipt(null);
                    setFormResetKey((k) => k + 1);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Submit Another Agent</span>
                </button>
              ) : (
                <a
                  href={portalLoginUrl}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Go to Portal Login</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        ) : (
          <AgentFormModal
            key={formResetKey}
            mode="create"
            publicSignup
            inviteId={invite?.inviteId}
            activeCycle={inviteParams.cycle}
            initialTeamLeader={invite?.teamLeaderName || inviteParams.tl}
            initialGeographicArea={invite?.geographicArea || inviteParams.area}
            onSuccess={() => {}}
            onSubmitted={(details) => setSubmittedReceipt(details)}
          />
        )}
      </main>

      <footer className="py-4 px-6 border-t border-slate-200 bg-white text-center text-xs text-slate-500">
        Cerebus Cyber Forensics · Portal Onboarding
      </footer>
    </div>
  );
}
