import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  ShieldCheck,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  fetchLinkedUserForSignupDetails,
  fetchSignupDetailsByAgentId,
  issueFreshAgentPortalCredentials,
  sendAgentPasswordReset,
} from '../services/ledgerService';
import {
  AGENT_LOGIN_DOMAIN,
  AgentRecord,
  isPrimarySuperUserAccount,
  isSuperUser,
  SignupDetailsRecord,
  SignupSource,
  UserAccount,
} from '../types';
import {
  formatTimestamp,
  getAgentFullName,
  maskAccountNumber,
} from '../utils/cycleUtils';
import { ExpandedPhotoTarget } from './PhotoLightboxModal';

interface AgentSignupDetailsModalProps {
  agent: AgentRecord;
  signupDetail?: SignupDetailsRecord | null;
  linkedUser?: UserAccount | null;
  actor: UserAccount;
  onPreviewDoc: (docId: string, title: string) => void;
  onExpandPhoto: (photo: ExpandedPhotoTarget) => void;
  onClose: () => void;
  onToast?: (message: string) => void;
}

function getSourceMeta(source?: SignupSource) {
  switch (source) {
    case 'public_signup':
      return {
        label: 'Public Signup Link',
        badgeClass: 'bg-blue-50 text-[#0812B8] border-blue-200',
      };
    case 'self_signup':
      return {
        label: 'Agent Self-Signup',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'staff_onboarded':
      return {
        label: 'Staff Onboarded',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      };
    default:
      return {
        label: agentFallbackSourceLabel(),
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function agentFallbackSourceLabel() {
  return 'Recorded Registration';
}

function deriveUsernameFromEmail(email?: string): string {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return '';
  const suffix = `@${AGENT_LOGIN_DOMAIN.toLowerCase()}`;
  if (clean.endsWith(suffix)) {
    return clean.slice(0, -suffix.length);
  }
  return clean;
}

export function AgentSignupDetailsModal({
  agent,
  signupDetail: initialSignupDetail,
  linkedUser: initialLinkedUser,
  actor,
  onPreviewDoc,
  onExpandPhoto,
  onClose,
  onToast,
}: AgentSignupDetailsModalProps) {
  const [fetchedDetail, setFetchedDetail] =
    useState<SignupDetailsRecord | null>(initialSignupDetail ?? null);
  const [fetchedUser, setFetchedUser] = useState<UserAccount | null>(
    initialLinkedUser ?? null,
  );
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [revealPassword, setRevealPassword] = useState(false);
  const [revealBankAcct, setRevealBankAcct] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [resetEmailBusy, setResetEmailBusy] = useState(false);
  const [resetEmailSentTo, setResetEmailSentTo] = useState('');
  const [confirmIssueNew, setConfirmIssueNew] = useState(false);
  const [issuingCreds, setIssuingCreds] = useState(false);
  const [credError, setCredError] = useState('');

  const actorIsSuper =
    isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);

  const canAccess =
    actorIsSuper ||
    (actor.role === 'team_leader' &&
      Boolean(actor.teamLeaderName) &&
      actor.teamLeaderName === agent.cerebusTeamLeader);

  useEffect(() => {
    setFetchedDetail(initialSignupDetail ?? null);
  }, [initialSignupDetail, agent.agentId]);

  useEffect(() => {
    setFetchedUser(initialLinkedUser ?? null);
  }, [initialLinkedUser, agent.agentId]);

  useEffect(() => {
    setRevealPassword(false);
    setResetEmailSentTo('');
    setConfirmIssueNew(false);
    setCredError('');
  }, [agent.agentId]);

  useEffect(() => {
    if (!canAccess) return;
    let cancelled = false;
    const needsDetail = !initialSignupDetail;
    const needsUser =
      !initialLinkedUser &&
      Boolean(agent.ownerUid) &&
      agent.ownerUid !== 'public_signup';

    if (!needsDetail && !needsUser) return;

    setLoadingExtra(true);
    void Promise.all([
      needsDetail
        ? fetchSignupDetailsByAgentId(agent.agentId)
        : Promise.resolve(null),
      needsUser
        ? fetchLinkedUserForSignupDetails(agent.ownerUid)
        : Promise.resolve(null),
    ])
      .then(([detailRes, userRes]) => {
        if (cancelled) return;
        if (detailRes) setFetchedDetail(detailRes);
        if (userRes) setFetchedUser(userRes);
      })
      .finally(() => {
        if (!cancelled) setLoadingExtra(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    agent.agentId,
    agent.ownerUid,
    canAccess,
    initialLinkedUser,
    initialSignupDetail,
  ]);

  if (!canAccess) {
    return null;
  }

  const fullName = getAgentFullName(agent);
  const detail = fetchedDetail;
  const user = fetchedUser;

  const loginUsername =
    detail?.loginUsername ||
    deriveUsernameFromEmail(user?.email) ||
    'Not provisioned';
  const authEmail = detail?.authEmail || user?.email || agent.emailAddress;
  const tempPassword = detail?.initialTempPassword || '';
  const sourceMeta = getSourceMeta(detail?.signupSource);
  const canSendResetEmail = Boolean(
    authEmail &&
      authEmail.includes('@') &&
      !authEmail.toLowerCase().endsWith(`@${AGENT_LOGIN_DOMAIN.toLowerCase()}`),
  );

  const handleCopy = (label: string, value: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedField(label);
      onToast?.(`Copied ${label} to clipboard.`);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === label ? null : prev));
      }, 2000);
    });
  };

  const handleSendPasswordReset = async () => {
    if (!canSendResetEmail || resetEmailBusy) return;
    setCredError('');
    setResetEmailBusy(true);
    try {
      await sendAgentPasswordReset(authEmail);
      setResetEmailSentTo(authEmail);
      onToast?.(`Password reset link sent to ${authEmail}.`);
    } catch (err) {
      setCredError(
        err instanceof Error
          ? err.message
          : 'Unable to send password reset email.',
      );
    } finally {
      setResetEmailBusy(false);
    }
  };

  const handleIssueFreshCredentials = async () => {
    if (!actorIsSuper || issuingCreds) return;
    setCredError('');
    setIssuingCreds(true);
    try {
      const issued = await issueFreshAgentPortalCredentials(agent, actor);
      setFetchedDetail(issued.signupDetail);
      setFetchedUser(issued.user);
      setRevealPassword(true);
      setConfirmIssueNew(false);
      setResetEmailSentTo('');
      onToast?.(
        `Issued new portal login (${issued.credentials.loginUsername}) for ${agent.cerebusAgentCode}.`,
      );
    } catch (err) {
      setCredError(
        err instanceof Error
          ? err.message
          : 'Unable to generate new portal credentials.',
      );
    } finally {
      setIssuingCreds(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Signup Details — ${fullName}`}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-white">
          <div className="flex items-start gap-3.5 min-w-0">
            {agent.photoThumbUrl || agent.photoDocId ? (
              <button
                type="button"
                onClick={() =>
                  onExpandPhoto({
                    title: fullName,
                    subtitle: `${agent.cerebusAgentCode} · ${agent.geographicArea}`,
                    docId: agent.photoDocId,
                    fallbackThumbUrl: agent.photoThumbUrl,
                    fileName: agent.photoDocName,
                  })
                }
                className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#0812B8]"
              >
                {agent.photoThumbUrl ? (
                  <img
                    src={agent.photoThumbUrl}
                    alt={fullName}
                    className="w-14 h-14 object-cover"
                  />
                ) : (
                  <div className="w-14 h-14 flex items-center justify-center text-slate-400">
                    <User className="w-6 h-6" />
                  </div>
                )}
              </button>
            ) : (
              <div className="w-14 h-14 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                <User className="w-6 h-6" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono tabular-nums text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                  {agent.cerebusAgentCode}
                </span>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded border ${sourceMeta.badgeClass}`}
                >
                  {sourceMeta.label}
                </span>
                {loadingExtra && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Syncing status...
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-1 truncate">
                Login Credentials &amp; Signup Details · {fullName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Team Leader:{' '}
                <span className="font-medium text-slate-700">
                  {agent.cerebusTeamLeader}
                </span>{' '}
                · Sales Area: {agent.geographicArea}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close signup details"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Portal Credentials & Sign-In Activity */}
          <section className="border border-blue-200 bg-blue-50/40 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0812B8]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Portal Login &amp; Sign-In Activity
                </h3>
              </div>
              {user ? (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border ${
                    user.hasSignedIn
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {user.hasSignedIn ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Signed In</span>
                    </>
                  ) : (
                    <span>Not Signed In Yet</span>
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border bg-slate-100 text-slate-600 border-slate-200">
                  <span>Portal Account Provisioned</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Portal Username
                </p>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="font-mono text-sm font-semibold text-slate-900 break-all">
                    {loginUsername}
                  </span>
                  {loginUsername !== 'Not provisioned' && (
                    <button
                      type="button"
                      onClick={() => handleCopy('username', loginUsername)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer shrink-0"
                    >
                      {copiedField === 'username' ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Copy</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                    Initial Temporary Password
                  </p>
                  {tempPassword && (
                    <button
                      type="button"
                      onClick={() => setRevealPassword((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0812B8] hover:underline cursor-pointer"
                    >
                      {revealPassword ? (
                        <>
                          <EyeOff className="w-3 h-3" />
                          <span>Hide</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" />
                          <span>Reveal</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 mt-1">
                  {tempPassword ? (
                    <>
                      <span className="font-mono text-sm font-semibold text-slate-900 break-all">
                        {revealPassword ? tempPassword : '••••••••••••'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy('temporary password', tempPassword)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer shrink-0"
                      >
                        {copiedField === 'temporary password' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copy</span>
                      </button>
                    </>
                  ) : (
                    <div className="w-full space-y-2">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Not stored (earlier signup or user-chosen password).
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canSendResetEmail && (
                          <button
                            type="button"
                            disabled={resetEmailBusy || issuingCreds}
                            onClick={() => void handleSendPasswordReset()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0812B8] bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded cursor-pointer"
                          >
                            {resetEmailBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Mail className="w-3 h-3" />
                            )}
                            <span>
                              {resetEmailBusy ? 'Sending...' : 'Send Reset Email'}
                            </span>
                          </button>
                        )}
                        {actorIsSuper && !confirmIssueNew && (
                          <button
                            type="button"
                            disabled={issuingCreds || resetEmailBusy}
                            onClick={() => setConfirmIssueNew(true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-50 rounded cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Issue Temp Password</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {resetEmailSentTo && (
                  <p className="text-[11px] text-emerald-700 mt-2">
                    Password reset link sent to{' '}
                    <span className="font-mono">{resetEmailSentTo}</span>.
                  </p>
                )}

                {credError && (
                  <p className="text-[11px] text-red-700 mt-2">{credError}</p>
                )}

                {actorIsSuper && confirmIssueNew && (
                  <div className="mt-2.5 p-2.5 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
                    <p className="text-[11px] text-amber-900 leading-relaxed">
                      This generates a new portal username and visible temporary password linked to{' '}
                      <span className="font-semibold">{agent.cerebusAgentCode}</span>.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={issuingCreds}
                        onClick={() => void handleIssueFreshCredentials()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded cursor-pointer"
                      >
                        {issuingCreds && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>
                          {issuingCreds
                            ? 'Generating...'
                            : 'Confirm & Reveal'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={issuingCreds}
                        onClick={() => setConfirmIssueNew(false)}
                        className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 text-xs">
              <div>
                <dt className="text-slate-500">Portal Auth Email</dt>
                <dd className="font-mono text-slate-900 break-all mt-0.5">
                  {authEmail}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Signed Up At</dt>
                <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatTimestamp(detail?.createdAt || agent.timestamp)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">First Sign-In</dt>
                <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatTimestamp(user?.firstSignInAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Last Sign-In</dt>
                <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatTimestamp(user?.lastSignInAt)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200/70 text-xs text-slate-600">
              <span>
                Submitted by:{' '}
                <span className="font-medium text-slate-900">
                  {detail?.submittedByName || fullName}
                </span>
              </span>
              <span>
                Account status:{' '}
                <span className="font-medium capitalize text-slate-900">
                  {user?.accountStatus || 'active'}
                </span>
              </span>
            </div>
          </section>

          {/* 01 · Cerebus Assignment */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200 pb-1.5">
              01 · Cerebus Assignment
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Sales Area</dt>
                <dd className="text-slate-900 font-medium">
                  {agent.geographicArea}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Cerebus Team Leader</dt>
                <dd className="text-slate-900 font-medium">
                  {agent.cerebusTeamLeader}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Skhokho Agent Code</dt>
                <dd className="font-mono tabular-nums text-slate-900 font-semibold">
                  {agent.cerebusAgentCode}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">MoMo Agent</dt>
                <dd className="text-slate-900">{agent.momoAgent || 'No'}</dd>
              </div>
            </dl>
          </section>

          {/* 02 · Personal Identity & Residential Address */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200 pb-1.5">
              02 · Personal Identity &amp; Residential Address
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Full Legal Name</dt>
                <dd className="text-slate-900 font-medium">{fullName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Informal Name</dt>
                <dd className="text-slate-900">{agent.informalName || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">ID Document Type</dt>
                <dd className="text-slate-900">{agent.idDocumentType}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">ID / Passport Number</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {agent.idPassportNumber}
                </dd>
              </div>
              {(agent.idDocumentType !== 'National ID' ||
                agent.passportExpiryDate) && (
                <div>
                  <dt className="text-xs text-slate-500">ID Expiry Date</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {agent.passportExpiryDate || '—'}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-slate-500">Date of Birth</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {agent.dateOfBirth || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Country of Birth</dt>
                <dd className="text-slate-900">
                  {agent.countryOfBirth || agent.nationality || '—'}{' '}
                  {agent.countryCode ? `(${agent.countryCode})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Gender / Disability</dt>
                <dd className="text-slate-900">
                  {agent.gender || '—'} ·{' '}
                  {agent.isDisabled === 'Yes'
                    ? `Yes (${agent.disabilityType || 'Unspecified'})`
                    : 'No disability'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Residential Address</dt>
                <dd className="text-slate-900">
                  {agent.residentialAddress ||
                    [
                      agent.streetNumber,
                      agent.streetName,
                      agent.suburb,
                      agent.townCity,
                      agent.postalCode,
                      agent.province,
                    ]
                      .filter(Boolean)
                      .join(', ') ||
                    '—'}
                </dd>
              </div>
              {typeof agent.locationLat === 'number' &&
                typeof agent.locationLng === 'number' && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">
                      Captured GPS Coordinates
                    </dt>
                    <dd className="text-xs font-mono text-slate-700 flex items-center gap-1.5 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#0812B8]" />
                      <span>
                        {agent.locationLat.toFixed(5)},{' '}
                        {agent.locationLng.toFixed(5)}
                      </span>
                    </dd>
                  </div>
                )}
            </dl>
          </section>

          {/* 03 · Contact Channels & Next of Kin */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200 pb-1.5">
              03 · Contact Channels &amp; Next of Kin
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Personal Email</dt>
                <dd className="text-slate-900 break-all">
                  {agent.emailAddress || agent.email}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Cellphone Number</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {agent.cellphoneNumber}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">WhatsApp Number</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {agent.whatsappNumber || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Next of Kin</dt>
                <dd className="text-slate-900">
                  {agent.nextOfKinName
                    ? `${agent.nextOfKinName}${agent.nextOfKinRelationship ? ` (${agent.nextOfKinRelationship})` : ''}${agent.nextOfKinContactNumber ? ` · ${agent.nextOfKinContactNumber}` : ''}`
                    : '—'}
                </dd>
              </div>
              {agent.yourComments && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Signup Comments</dt>
                  <dd className="text-slate-700">{agent.yourComments}</dd>
                </div>
              )}
            </dl>
          </section>

          {/* 04 · Kit & 05 · Banking */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section className="space-y-2.5 border border-slate-200 rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                04 · Uniform Kit
              </h3>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Style</dt>
                  <dd className="text-slate-900">{agent.tShirtStyle}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">T-Shirt</dt>
                  <dd className="text-slate-900">{agent.tShirtSize}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Hat</dt>
                  <dd className="text-slate-900">{agent.hatSize || '—'}</dd>
                </div>
              </dl>
            </section>

            <section className="space-y-2.5 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  05 · Banking Details
                </h3>
                <button
                  type="button"
                  onClick={() => setRevealBankAcct((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0812B8] hover:underline cursor-pointer"
                >
                  {revealBankAcct ? (
                    <>
                      <EyeOff className="w-3 h-3" />
                      Hide
                    </>
                  ) : (
                    <>
                      <Eye className="w-3 h-3" />
                      Reveal
                    </>
                  )}
                </button>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Bank</dt>
                  <dd className="text-slate-900 font-medium">
                    {agent.bankNameAndCode}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Account Holder</dt>
                  <dd className="text-slate-900">{agent.accountHolderName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Account Number</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {revealBankAcct
                      ? agent.accountNumber
                      : maskAccountNumber(agent.accountNumber)}
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* 06 · Compliance Documents */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                06 · Uploaded Compliance Documents
              </h3>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Click to inspect
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg bg-slate-50/60">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">
                    ID / Passport Copy
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {agent.idDocName || 'Not uploaded'}
                  </p>
                </div>
                {agent.idDocId ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewDoc(agent.idDocId!, 'ID / Passport Document')
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Preview
                  </button>
                ) : (
                  <span className="text-xs text-red-700 shrink-0">Missing</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg bg-slate-50/60">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">
                    Bank Statement / Proof
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {agent.latestBankDocName || 'Not uploaded'}
                  </p>
                </div>
                {agent.latestBankDocId ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewDoc(
                        agent.latestBankDocId!,
                        'Signup Bank Statement',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Preview
                  </button>
                ) : (
                  <span className="text-xs text-red-700 shrink-0">Missing</span>
                )}
              </div>

              {agent.contractDocId && (
                <div className="flex items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg bg-slate-50/60">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Signed Contract
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {agent.contractDocName || 'Contract on file'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewDoc(agent.contractDocId!, 'Signed Contract')
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Preview
                  </button>
                </div>
              )}

              {(agent.photoDocId || agent.photoThumbUrl) && (
                <div className="flex items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg bg-slate-50/60">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Agent Face Photo
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {agent.photoDocName || 'Uploaded at registration'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onExpandPhoto({
                        title: fullName,
                        subtitle: `${agent.cerebusAgentCode} · Face Photo`,
                        docId: agent.photoDocId,
                        fallbackThumbUrl: agent.photoThumbUrl,
                        fileName: agent.photoDocName,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer shrink-0"
                  >
                    <User className="w-3.5 h-3.5" />
                    Expand
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
