import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  Copy,
  Link2,
  Loader2,
  RotateCcw,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  createSignupInvite,
  updateSignupInviteActive,
} from '../services/ledgerService';
import {
  GEOGRAPHIC_AREAS,
  isAdminOrSuper,
  isSuperUser,
  OFFICIAL_TEAM_LEADERS,
  SignupInvite,
  UserAccount,
  UserRole,
} from '../types';
import { toMillis } from '../utils/cycleUtils';
import { getUserRoleTheme } from '../utils/roleTheme';

interface SignupLinkModalProps {
  activeCycle: string;
  actor: UserAccount;
  users?: UserAccount[];
  teamLeaderOptions: string[];
  onClose: () => void;
  onToast: (message: string) => void;
}

const ROLE_OPTIONS: {
  role: UserRole;
  label: string;
  shortDesc: string;
}[] = [
  {
    role: 'agent',
    label: 'Agent',
    shortDesc: 'Full agent onboarding form + portal login',
  },
  {
    role: 'team_leader',
    label: 'Team Lead',
    shortDesc: 'Team Lead portal account scoped to a team',
  },
  {
    role: 'admin',
    label: 'Admin',
    shortDesc: 'Operations Admin access (verify docs & payments)',
  },
  {
    role: 'super_user',
    label: 'Super User',
    shortDesc: 'Highest authority (final confirmations & all roles)',
  },
];

function buildInviteUrl(invite: SignupInvite): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('mode', 'signup');
  url.searchParams.set('invite', invite.inviteId);
  url.searchParams.set('role', invite.role);
  return url.toString();
}

export function SignupLinkModal({
  actor,
  users = [],
  teamLeaderOptions,
  onClose,
  onToast,
}: SignupLinkModalProps) {
  const actorIsSuper = isSuperUser(actor.role);
  const actorIsAdmin = isAdminOrSuper(actor.role);

  const [selectedRole, setSelectedRole] = useState<UserRole>('agent');
  const [teamLeader, setTeamLeader] = useState(
    actor.role === 'team_leader' ? actor.teamLeaderName || '' : '',
  );
  const [geographicArea, setGeographicArea] = useState('');
  const [label, setLabel] = useState('');
  const [usageMode, setUsageMode] = useState<'single' | 'unlimited'>('unlimited');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState<SignupInvite | null>(
    null,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recentInvites, setRecentInvites] = useState<SignupInvite[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const allTeamLeaders = useMemo(
    () =>
      Array.from(
        new Set([...OFFICIAL_TEAM_LEADERS, ...teamLeaderOptions]),
      ).sort(),
    [teamLeaderOptions],
  );

  const assignedLeaderMap = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const u of users) {
      if (
        u.role === 'team_leader' &&
        (u.accountStatus || 'active') === 'active' &&
        u.teamLeaderName?.trim()
      ) {
        map.set(u.teamLeaderName.trim().toLowerCase(), u);
      }
    }
    return map;
  }, [users]);

  useEffect(() => {
    const q = actorIsAdmin
      ? collection(db, 'signup_invites')
      : query(
          collection(db, 'signup_invites'),
          where('createdByUid', '==', actor.uid),
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SignupInvite)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setRecentInvites(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'signup_invites'),
    );
    return () => unsub();
  }, [actor.uid, actorIsAdmin]);

  const canSelectRole = (role: UserRole): boolean => {
    if (actorIsSuper) return true;
    if (actor.role === 'admin') {
      return role === 'team_leader' || role === 'agent';
    }
    return role === 'agent';
  };

  const handleRolePick = (role: UserRole) => {
    if (!canSelectRole(role)) return;
    setError('');
    setSelectedRole(role);
    setGeneratedInvite(null);
    if (role === 'agent') {
      setUsageMode('unlimited');
      if (actor.role === 'team_leader') {
        setTeamLeader(actor.teamLeaderName || '');
      }
    } else {
      setUsageMode('single');
      setGeographicArea('');
      if (role !== 'team_leader') {
        setTeamLeader('');
      }
    }
  };

  const generatedUrl = useMemo(
    () => (generatedInvite ? buildInviteUrl(generatedInvite) : ''),
    [generatedInvite],
  );

  const copyText = async (key: string, text: string, msg?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onToast(msg || 'Copied signup link to clipboard.');
      window.setTimeout(() => setCopiedId(null), 2400);
    } catch {
      onToast('Select and copy the signup link manually.');
    }
  };

  const handleGenerate = async () => {
    setError('');
    if (selectedRole === 'team_leader' && !teamLeader.trim()) {
      setError('Please select the Team Lead scope for this Team Lead link.');
      return;
    }

    setCreating(true);
    try {
      const created = await createSignupInvite(
        {
          role: selectedRole,
          teamLeaderName:
            selectedRole === 'team_leader' || selectedRole === 'agent'
              ? teamLeader
              : '',
          geographicArea: selectedRole === 'agent' ? geographicArea : '',
          label,
          maxUses: usageMode === 'single' ? 1 : 0,
        },
        actor,
      );
      setGeneratedInvite(created);
      const link = buildInviteUrl(created);
      await copyText(
        'primary',
        link,
        `Generated and copied ${getUserRoleTheme(selectedRole).label} signup link.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create signup link.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (invite: SignupInvite) => {
    setError('');
    setTogglingId(invite.inviteId);
    try {
      await updateSignupInviteActive(invite, !invite.active, actor);
      onToast(
        invite.active ? 'Signup link revoked.' : 'Signup link reactivated.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update signup link.',
      );
    } finally {
      setTogglingId(null);
    }
  };

  const existingLeaderConflict =
    selectedRole === 'team_leader' && teamLeader
      ? assignedLeaderMap.get(teamLeader.trim().toLowerCase())
      : undefined;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0812B8]/10 text-[#0812B8] flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Role-Linked Signup Link Generator
              </h2>
              <p className="text-xs text-slate-500">
                Share a signup link tied to a role — anyone who registers through it automatically receives that role.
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

        <div className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Step 1: Select Assigned Role */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-900">
              1. Select Role Assigned by This Link
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ROLE_OPTIONS.map((opt) => {
                const allowed = canSelectRole(opt.role);
                const selected = selectedRole === opt.role;
                const theme = getUserRoleTheme(opt.role);
                return (
                  <button
                    key={opt.role}
                    type="button"
                    disabled={!allowed}
                    onClick={() => handleRolePick(opt.role)}
                    className={`text-left p-3 rounded-xl border transition-all ${
                      !allowed
                        ? 'opacity-50 bg-slate-50 border-slate-200 cursor-not-allowed'
                        : selected
                          ? 'border-[#0812B8] bg-[#0812B8]/5 ring-1 ring-[#0812B8] cursor-pointer'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-semibold rounded border ${theme.rowAccent}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${theme.dotBg}`}
                        />
                        {opt.label}
                      </span>
                      {!allowed ? (
                        <span className="text-[10px] font-medium text-slate-400">
                          Super User only
                        </span>
                      ) : selected ? (
                        <Check className="w-4 h-4 text-[#0812B8] shrink-0" />
                      ) : null}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                      {opt.shortDesc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Role-Specific Settings */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <p className="text-xs font-semibold text-slate-900">
              2. Link Options
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {selectedRole === 'team_leader' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Team Lead Scope <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={teamLeader}
                    onChange={(e) => setTeamLeader(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select Team Lead...</option>
                    {allTeamLeaders.map((tl) => {
                      const claimed = assignedLeaderMap.get(tl.toLowerCase());
                      return (
                        <option key={tl} value={tl}>
                          {tl}
                          {claimed ? ` (Currently assigned to ${claimed.displayName})` : ''}
                        </option>
                      );
                    })}
                  </select>
                  {existingLeaderConflict && (
                    <p className="text-[11px] text-amber-700 mt-1">
                      Note: &ldquo;{teamLeader}&rdquo; is currently assigned to{' '}
                      {existingLeaderConflict.displayName}.
                    </p>
                  )}
                </div>
              )}

              {selectedRole === 'agent' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Pre-fill Team Leader
                    </label>
                    <select
                      value={teamLeader}
                      disabled={actor.role === 'team_leader'}
                      onChange={(e) => setTeamLeader(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Optional (Agent selects)</option>
                      {allTeamLeaders.map((tl) => (
                        <option key={tl} value={tl}>
                          {tl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Pre-fill Location / Area
                    </label>
                    <select
                      value={geographicArea}
                      onChange={(e) => setGeographicArea(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Optional (Agent selects)</option>
                      {GEOGRAPHIC_AREAS.map((area) => (
                        <option key={area} value={area}>
                          {area}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Link Usage Limit
                </label>
                <select
                  value={usageMode}
                  onChange={(e) =>
                    setUsageMode(e.target.value as 'single' | 'unlimited')
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="single">Single-use (1 signup)</option>
                  <option value="unlimited">Multi-use (Unlimited signups)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Optional Note / Recipient
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Ops Admin invite"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {creating
                    ? 'Creating Link...'
                    : `Generate & Copy ${ROLE_OPTIONS.find((r) => r.role === selectedRole)?.label} Link`}
                </span>
              </button>
            </div>
          </div>

          {/* Generated Link Output */}
          {generatedInvite && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900">
                  Ready to Share ·{' '}
                  {getUserRoleTheme(generatedInvite.role).label}
                  {generatedInvite.teamLeaderName
                    ? ` (${generatedInvite.teamLeaderName})`
                    : ''}
                </span>
                <span className="text-[11px] font-mono text-emerald-800">
                  {generatedInvite.maxUses === 1
                    ? 'Single-use'
                    : 'Unlimited uses'}
                </span>
              </div>
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  readOnly
                  value={generatedUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-800 bg-white border border-emerald-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => void copyText('primary', generatedUrl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedId === 'primary' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Recent Generated Links */}
          {recentInvites.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-slate-500" />
                  Recent Role Signup Links ({recentInvites.length})
                </span>
              </div>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden max-h-52 overflow-y-auto">
                {recentInvites.slice(0, 12).map((inv) => {
                  const theme = getUserRoleTheme(inv.role);
                  const exhausted =
                    inv.maxUses > 0 && inv.usedCount >= inv.maxUses;
                  const usable = inv.active && !exhausted;
                  const invUrl = buildInviteUrl(inv);
                  return (
                    <div
                      key={inv.inviteId}
                      className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold rounded border ${theme.rowAccent}`}
                          >
                            {theme.label}
                          </span>
                          {inv.teamLeaderName && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700">
                              <Users className="w-3 h-3 text-slate-400" />
                              {inv.teamLeaderName}
                            </span>
                          )}
                          {inv.label && (
                            <span className="text-[11px] text-slate-600 truncate max-w-[160px]">
                              · {inv.label}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-slate-500">
                          Uses: {inv.usedCount}/
                          {inv.maxUses === 0 ? '∞' : inv.maxUses} ·{' '}
                          <span
                            className={
                              usable
                                ? 'text-emerald-700 font-semibold'
                                : 'text-slate-500'
                            }
                          >
                            {usable
                              ? 'Active'
                              : exhausted
                                ? 'Used'
                                : 'Revoked'}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {usable && (
                          <button
                            type="button"
                            onClick={() => void copyText(inv.inviteId, invUrl)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            {copiedId === inv.inviteId ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                        {!exhausted && (
                          <button
                            type="button"
                            disabled={togglingId === inv.inviteId}
                            onClick={() => void handleToggleActive(inv)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer disabled:opacity-50 ${
                              inv.active
                                ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {inv.active ? (
                              <>
                                <Ban className="w-3 h-3" />
                                <span>Revoke</span>
                              </>
                            ) : (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                <span>Enable</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
