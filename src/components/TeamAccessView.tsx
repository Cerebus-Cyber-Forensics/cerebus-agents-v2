import React, { useMemo, useState } from 'react';
import {
  Archive,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileEdit,
  KeyRound,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  deleteArchivedUsersAndAgents,
  deleteUserAccount,
  provisionPlatformUserAccount,
  ProvisionPlatformUserResult,
  updateUserAccountStatus,
  updateUserRole,
} from '../services/ledgerService';
import {
  ADMIN_ACTIVATION_EMAILS,
  AgentRecord,
  ChangeRequestCategory,
  isAdminOrSuper,
  isPrimarySuperUserAccount,
  isSuperUser,
  OFFICIAL_TEAM_LEADERS,
  UserAccount,
  UserAccountStatus,
  UserRole,
} from '../types';
import { formatTimestamp, getAgentFullName, toMillis } from '../utils/cycleUtils';
import { getUserRoleTheme } from '../utils/roleTheme';

interface TeamAccessViewProps {
  users: UserAccount[];
  agents?: AgentRecord[];
  actor: UserAccount;
  teamLeaderOptions: string[];
  onRequestChange?: (opts: {
    category: ChangeRequestCategory;
    user?: UserAccount;
    targetName?: string;
    targetEmail?: string;
  }) => void;
  onToast: (message: string) => void;
}

type UserViewFilter =
  | 'active_all'
  | 'admins'
  | 'team_leaders'
  | 'agents_new'
  | 'signed_in'
  | 'never_signed_in'
  | 'disabled'
  | 'archived';

type UnifiedEntry =
  | {
      entryKey: string;
      kind: 'user';
      user: UserAccount;
      linkedAgent?: AgentRecord;
      displayName: string;
      subtitle: string;
      agentMeta?: string;
      role: UserRole;
      teamLeaderName: string;
      status: UserAccountStatus;
      hasSignedIn: boolean;
      firstSignInAt: unknown;
      lastSignInAt: unknown;
      sortTime: number;
    }
  | {
      entryKey: string;
      kind: 'unlinked_agent';
      agent: AgentRecord;
      displayName: string;
      subtitle: string;
      agentMeta: string;
      role: UserRole;
      teamLeaderName: string;
      status: 'directory_only';
      hasSignedIn: false;
      firstSignInAt: null;
      lastSignInAt: null;
      sortTime: number;
    }
  | {
      entryKey: string;
      kind: 'unlinked_leader';
      leaderName: string;
      displayName: string;
      subtitle: string;
      role: UserRole;
      teamLeaderName: string;
      status: 'directory_only';
      hasSignedIn: false;
      firstSignInAt: null;
      lastSignInAt: null;
      sortTime: number;
    }
  | {
      entryKey: string;
      kind: 'pending_admin';
      email: string;
      displayName: string;
      subtitle: string;
      role: 'admin';
      teamLeaderName: string;
      status: 'pending_login';
      hasSignedIn: false;
      firstSignInAt: null;
      lastSignInAt: null;
      sortTime: number;
    };

function getInitials(name: string, email: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getEffectiveStatus(user: UserAccount): UserAccountStatus {
  return user.accountStatus || 'active';
}

function hasEverSignedIn(user: UserAccount): boolean {
  return Boolean(user.hasSignedIn || user.firstSignInAt || user.lastSignInAt);
}

const ROLE_SORT_PRIORITY: Record<UserRole, number> = {
  super_user: 0,
  admin: 1,
  team_leader: 2,
  agent: 3,
};

export function TeamAccessView({
  users,
  agents = [],
  actor,
  teamLeaderOptions,
  onRequestChange,
  onToast,
}: TeamAccessViewProps) {
  const [roleDrafts, setRoleDrafts] = useState<
    Record<string, { role: UserRole; teamLeaderName: string }>
  >({});
  const [viewFilter, setViewFilter] = useState<UserViewFilter>('active_all');
  const [searchTerm, setSearchTerm] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [statusBusyUid, setStatusBusyUid] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [purgeArchivedOpen, setPurgeArchivedOpen] = useState(false);
  const [purgingArchived, setPurgingArchived] = useState(false);
  const [error, setError] = useState('');

  // Provisioned login receipt (after provisioning a directory record or creating a new user)
  const [provisionReceipt, setProvisionReceipt] =
    useState<ProvisionPlatformUserResult | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  // Add User modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newLoginOrEmail, setNewLoginOrEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('team_leader');
  const [newTeamLeaderName, setNewTeamLeaderName] = useState<string>(
    OFFICIAL_TEAM_LEADERS[0],
  );
  const [creatingUser, setCreatingUser] = useState(false);

  const actorIsSuper =
    isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);
  const inactiveAgentCount = useMemo(
    () => agents.filter((a) => a.status === 'inactive').length,
    [agents],
  );

  const leaderChoices = useMemo(
    () =>
      Array.from(
        new Set([...OFFICIAL_TEAM_LEADERS, ...teamLeaderOptions].filter(Boolean)),
      ).sort(),
    [teamLeaderOptions],
  );

  const agentMaps = useMemo(() => {
    const byId = new Map<string, AgentRecord>();
    const byOwnerUid = new Map<string, AgentRecord>();
    const byEmail = new Map<string, AgentRecord>();
    for (const a of agents) {
      byId.set(a.agentId, a);
      if (a.ownerUid && a.ownerUid !== 'public_signup') {
        byOwnerUid.set(a.ownerUid, a);
      }
      if (a.emailAddress) {
        byEmail.set(a.emailAddress.trim().toLowerCase(), a);
      }
    }
    return { byId, byOwnerUid, byEmail };
  }, [agents]);

  const unifiedEntries = useMemo<UnifiedEntry[]>(() => {
    const entries: UnifiedEntry[] = [];
    const matchedAgentIds = new Set<string>();
    const matchedLeaderNames = new Set<string>();
    const userEmails = new Set<string>();

    for (const u of users) {
      const emailLower = (u.email || '').trim().toLowerCase();
      if (emailLower) userEmails.add(emailLower);

      const linkedAgent =
        (u.linkedAgentId ? agentMaps.byId.get(u.linkedAgentId) : undefined) ||
        agentMaps.byOwnerUid.get(u.uid) ||
        (emailLower ? agentMaps.byEmail.get(emailLower) : undefined);

      if (linkedAgent) {
        matchedAgentIds.add(linkedAgent.agentId);
      }
      if (u.role === 'team_leader') {
        if (u.teamLeaderName) {
          matchedLeaderNames.add(u.teamLeaderName.trim().toLowerCase());
        }
        if (u.displayName) {
          matchedLeaderNames.add(u.displayName.trim().toLowerCase());
        }
      }

      const status = getEffectiveStatus(u);
      const signedInFlag = hasEverSignedIn(u);
      const agentMeta = linkedAgent
        ? `${linkedAgent.cerebusAgentCode} · ${linkedAgent.emailAddress}${
            linkedAgent.cerebusTeamLeader
              ? ` · Team: ${linkedAgent.cerebusTeamLeader}`
              : ''
          }`
        : u.teamLeaderName
          ? `Team Scope: ${u.teamLeaderName}`
          : undefined;

      entries.push({
        entryKey: u.uid,
        kind: 'user',
        user: u,
        linkedAgent,
        displayName: u.displayName || u.email,
        subtitle: u.email,
        agentMeta,
        role: u.role,
        teamLeaderName: u.teamLeaderName || '',
        status,
        hasSignedIn: signedInFlag,
        firstSignInAt: u.firstSignInAt || u.lastSignInAt || null,
        lastSignInAt: u.lastSignInAt || null,
        sortTime: Math.max(toMillis(u.createdAt), toMillis(u.lastSignInAt)),
      });
    }

    // Add directory Agents who do not yet have a matching /users document
    for (const a of agents) {
      if (matchedAgentIds.has(a.agentId)) continue;
      const fullName = getAgentFullName(a) || a.emailAddress || a.cerebusAgentCode;
      entries.push({
        entryKey: `dir_agent_${a.agentId}`,
        kind: 'unlinked_agent',
        agent: a,
        displayName: fullName,
        subtitle: a.emailAddress,
        agentMeta: `${a.cerebusAgentCode} · Area: ${a.geographicArea} · Team: ${a.cerebusTeamLeader}`,
        role: 'agent',
        teamLeaderName: a.cerebusTeamLeader || '',
        status: 'directory_only',
        hasSignedIn: false,
        firstSignInAt: null,
        lastSignInAt: null,
        sortTime: toMillis(a.timestamp),
      });
    }

    // Add official / directory Team Leaders who do not yet have a matching /users account
    for (const leader of leaderChoices) {
      if (matchedLeaderNames.has(leader.trim().toLowerCase())) continue;
      entries.push({
        entryKey: `dir_leader_${leader}`,
        kind: 'unlinked_leader',
        leaderName: leader,
        displayName: leader,
        subtitle: `Team Scope: ${leader}`,
        role: 'team_leader',
        teamLeaderName: leader,
        status: 'directory_only',
        hasSignedIn: false,
        firstSignInAt: null,
        lastSignInAt: null,
        sortTime: 0,
      });
    }

    // Add Bootstrapped Admin accounts not yet present in /users
    for (const adminEmail of ADMIN_ACTIVATION_EMAILS) {
      const lower = adminEmail.trim().toLowerCase();
      if (userEmails.has(lower)) continue;
      entries.push({
        entryKey: `pending_admin_${lower}`,
        kind: 'pending_admin',
        email: lower,
        displayName:
          lower === 'sikhosana.ts@gmail.com'
            ? 'Thulani Sikhosana'
            : 'Cerebus Admin',
        subtitle: lower,
        role: 'admin',
        teamLeaderName: '',
        status: 'pending_login',
        hasSignedIn: false,
        firstSignInAt: null,
        lastSignInAt: null,
        sortTime: 0,
      });
    }

    return entries;
  }, [users, agents, agentMaps, leaderChoices]);

  const counts = useMemo(() => {
    let activeAll = 0;
    let admins = 0;
    let teamLeaders = 0;
    let agentsCount = 0;
    let signedIn = 0;
    let neverSignedIn = 0;
    let disabled = 0;
    let archived = 0;

    for (const entry of unifiedEntries) {
      if (entry.status === 'archived') {
        archived += 1;
        continue;
      }
      activeAll += 1;
      if (isAdminOrSuper(entry.role)) admins += 1;
      else if (entry.role === 'team_leader') teamLeaders += 1;
      else if (entry.role === 'agent') agentsCount += 1;

      if (entry.status === 'disabled') disabled += 1;
      if (entry.hasSignedIn) signedIn += 1;
      else neverSignedIn += 1;
    }

    return {
      activeAll,
      admins,
      teamLeaders,
      agentsCount,
      signedIn,
      neverSignedIn,
      disabled,
      archived,
    };
  }, [unifiedEntries]);

  const visibleEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = unifiedEntries.filter((entry) => {
      if (viewFilter === 'archived') {
        if (entry.status !== 'archived') return false;
      } else if (viewFilter === 'disabled') {
        if (entry.status !== 'disabled') return false;
      } else {
        if (entry.status === 'archived') return false;
        if (viewFilter === 'admins' && !isAdminOrSuper(entry.role)) return false;
        if (viewFilter === 'team_leaders' && entry.role !== 'team_leader')
          return false;
        if (viewFilter === 'agents_new' && entry.role !== 'agent') return false;
        if (viewFilter === 'signed_in' && !entry.hasSignedIn) return false;
        if (viewFilter === 'never_signed_in' && entry.hasSignedIn) return false;
      }

      if (!q) return true;
      const haystack = [
        entry.displayName,
        entry.subtitle,
        entry.role.replace('_', ' '),
        entry.teamLeaderName,
        entry.kind === 'user' || entry.kind === 'unlinked_agent'
          ? entry.agentMeta || ''
          : '',
        entry.status,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (viewFilter === 'active_all') {
        const roleDiff = ROLE_SORT_PRIORITY[a.role] - ROLE_SORT_PRIORITY[b.role];
        if (roleDiff !== 0) return roleDiff;
      }
      const timeDiff = b.sortTime - a.sortTime;
      if (timeDiff !== 0) return timeDiff;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [unifiedEntries, viewFilter, searchTerm]);

  const resolveDefaultTeamLeader = (entry: UnifiedEntry): string => {
    if (entry.teamLeaderName) return entry.teamLeaderName;
    const matchedOfficial = leaderChoices.find(
      (tl) => tl.toLowerCase() === entry.displayName.trim().toLowerCase(),
    );
    if (matchedOfficial) return matchedOfficial;
    if (entry.kind === 'user' && entry.linkedAgent?.cerebusTeamLeader) {
      return entry.linkedAgent.cerebusTeamLeader;
    }
    return entry.displayName || leaderChoices[0] || '';
  };

  const handleSaveExistingUser = async (entry: Extract<UnifiedEntry, { kind: 'user' }>) => {
    const target = entry.user;
    setError('');
    const draft = roleDrafts[entry.entryKey] || {
      role: target.role,
      teamLeaderName: target.teamLeaderName || '',
    };

    if (!actorIsSuper && (target.role === 'super_user' || draft.role === 'super_user')) {
      setError('Only a Super User can assign or modify the Super User role.');
      return;
    }

    const nextLeaderName =
      draft.role === 'team_leader'
        ? (draft.teamLeaderName || resolveDefaultTeamLeader(entry)).trim()
        : '';

    if (draft.role === 'team_leader' && !nextLeaderName) {
      setError(
        `Please select a Team Scope for ${target.displayName || target.email}.`,
      );
      return;
    }

    setSavingKey(entry.entryKey);
    try {
      await updateUserRole(target, draft.role, nextLeaderName, actor);
      setRoleDrafts((prev) => {
        if (!(entry.entryKey in prev)) return prev;
        const next = { ...prev };
        delete next[entry.entryKey];
        return next;
      });
      onToast(
        `Assigned ${getUserRoleTheme(draft.role).label}${
          nextLeaderName ? ` (${nextLeaderName})` : ''
        } role to ${target.displayName || target.email}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update user access.',
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleProvisionDirectoryEntry = async (
    entry: Extract<UnifiedEntry, { kind: 'unlinked_agent' | 'unlinked_leader' }>,
  ) => {
    setError('');
    const draft = roleDrafts[entry.entryKey] || {
      role: entry.role,
      teamLeaderName: entry.teamLeaderName || '',
    };

    if (!actorIsSuper && draft.role === 'super_user') {
      setError('Only a Super User can assign the Super User role.');
      return;
    }

    const nextLeaderName =
      draft.role === 'team_leader'
        ? (draft.teamLeaderName || resolveDefaultTeamLeader(entry)).trim()
        : '';

    if (draft.role === 'team_leader' && !nextLeaderName) {
      setError(`Please select a Team Scope for ${entry.displayName}.`);
      return;
    }

    setSavingKey(entry.entryKey);
    try {
      const res = await provisionPlatformUserAccount({
        displayName: entry.displayName,
        loginOrEmail:
          entry.kind === 'unlinked_agent'
            ? entry.agent.cerebusAgentCode
            : entry.leaderName.replace(/\s+/g, '.'),
        role: draft.role,
        teamLeaderName: nextLeaderName,
        linkedAgentId:
          entry.kind === 'unlinked_agent' ? entry.agent.agentId : undefined,
        actor,
      });
      setProvisionReceipt(res);
      setRoleDrafts((prev) => {
        if (!(entry.entryKey in prev)) return prev;
        const next = { ...prev };
        delete next[entry.entryKey];
        return next;
      });
      onToast(
        `Created portal login for ${entry.displayName} as ${getUserRoleTheme(draft.role).label}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to provision user login and role.',
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleCreateNewUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!newDisplayName.trim()) {
      setError('Please enter the user’s full name.');
      return;
    }
    if (newRole === 'team_leader' && !newTeamLeaderName.trim()) {
      setError('Please select a Team Scope for the Team Leader.');
      return;
    }
    setCreatingUser(true);
    try {
      const res = await provisionPlatformUserAccount({
        displayName: newDisplayName.trim(),
        loginOrEmail: newLoginOrEmail.trim(),
        role: newRole,
        teamLeaderName:
          newRole === 'team_leader' ? newTeamLeaderName.trim() : '',
        actor,
      });
      setProvisionReceipt(res);
      setAddModalOpen(false);
      setNewDisplayName('');
      setNewLoginOrEmail('');
      onToast(
        `Created ${getUserRoleTheme(newRole).label} account for ${res.user.displayName}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create platform user.',
      );
    } finally {
      setCreatingUser(false);
    }
  };

  const handleStatusChange = async (
    target: UserAccount,
    nextStatus: UserAccountStatus,
  ) => {
    setError('');
    setStatusBusyUid(target.uid);
    try {
      await updateUserAccountStatus(target, nextStatus, actor);
      const verb =
        nextStatus === 'disabled'
          ? 'Disabled'
          : nextStatus === 'archived'
            ? 'Archived'
            : 'Restored';
      onToast(`${verb} user account ${target.email}.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update user account status.',
      );
    } finally {
      setStatusBusyUid(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setDeletingUid(deleteTarget.uid);
    try {
      await deleteUserAccount(deleteTarget, actor);
      const deletedEmail = deleteTarget.email;
      setDeleteTarget(null);
      onToast(`Deleted user account ${deletedEmail}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to delete user account.',
      );
    } finally {
      setDeletingUid(null);
    }
  };

  const handleConfirmPurgeArchived = async () => {
    if (purgingArchived) return;
    setError('');
    setPurgingArchived(true);
    try {
      const res = await deleteArchivedUsersAndAgents(actor);
      setPurgeArchivedOpen(false);
      onToast(
        `Deleted ${res.deletedUsers} archived user(s) and ${res.deletedInactiveAgents} inactive agent(s).`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to delete archived records.',
      );
    } finally {
      setPurgingArchived(false);
    }
  };

  const copyText = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      // Clipboard may be restricted
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          {error}
        </div>
      )}

      {provisionReceipt && (
        <div className="bg-[#0B1120] text-white rounded-xl p-5 border border-slate-800 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
              <div>
                <h4 className="text-sm font-semibold text-white">
                  Portal Login Created · {provisionReceipt.user.displayName} (
                  {getUserRoleTheme(provisionReceipt.user.role).label})
                </h4>
                <p className="text-xs text-slate-300 mt-0.5">
                  Share these one-time credentials so they can sign in at{' '}
                  <span className="font-mono text-white">
                    {window.location.origin}
                  </span>
                  .
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'all',
                    `Portal URL: ${window.location.origin}\nLogin: ${provisionReceipt.credentials.loginUsername}\nTemp Password: ${provisionReceipt.credentials.tempPassword}`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#1420D8] rounded-md cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'all' ? (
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
              <button
                type="button"
                onClick={() => setProvisionReceipt(null)}
                aria-label="Dismiss credentials receipt"
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-slate-400 block">User Login</span>
                <span className="font-mono font-semibold text-sm text-white break-all">
                  {provisionReceipt.credentials.loginUsername}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'login',
                    provisionReceipt.credentials.loginUsername,
                  )
                }
                aria-label="Copy login"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer shrink-0"
              >
                {copiedKey === 'login' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-slate-400 block">Temporary Password</span>
                <span className="font-mono font-semibold text-sm text-amber-300 break-all">
                  {provisionReceipt.credentials.tempPassword}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'pass',
                    provisionReceipt.credentials.tempPassword,
                  )
                }
                aria-label="Copy temporary password"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer shrink-0"
              >
                {copiedKey === 'pass' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-slate-700 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Platform Users &amp; Post-Signup Role Assignments
                </h3>
                <p className="text-xs text-slate-500">
                  {actorIsSuper
                    ? 'Super User control: all Admins, Team Leaders, and Agents are managed here with role and team scope assignment.'
                    : 'View-only directory: Admins cannot assign roles, create logins, or remove users directly. Submit a Change Request for a Super User to action.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {actorIsSuper ? (
                <>
                  {(counts.archived > 0 || inactiveAgentCount > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setPurgeArchivedOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        Delete All Archived ({counts.archived + inactiveAgentCount})
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setAddModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add User / Role</span>
                  </button>
                </>
              ) : (
                onRequestChange && (
                  <button
                    type="button"
                    onClick={() => onRequestChange({ category: 'user_role' })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                    <span>Request Role / User Change</span>
                  </button>
                )
              )}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  ['active_all', `All (${counts.activeAll})`],
                  ['admins', `Admins (${counts.admins})`],
                  ['team_leaders', `Team Leaders (${counts.teamLeaders})`],
                  ['agents_new', `Agents (${counts.agentsCount})`],
                  ['signed_in', `Signed In (${counts.signedIn})`],
                  ['never_signed_in', `Never Signed In (${counts.neverSignedIn})`],
                  ['disabled', `Disabled (${counts.disabled})`],
                  ['archived', `Archived (${counts.archived})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setViewFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name, code, email, role, or team..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-slate-900">
              No matching users in this view
            </p>
            <p className="text-xs text-slate-500">
              {viewFilter === 'signed_in'
                ? 'Users appear here once they complete their first sign-in to the portal.'
                : viewFilter === 'never_signed_in'
                  ? 'All active user accounts have signed in at least once.'
                  : viewFilter === 'agents_new'
                    ? 'Onboarded and signed-up agents appear here so Admins can assign their portal roles.'
                    : 'Switch filter tabs or clear your search query to view other accounts.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">User</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">
                    First Sign-In Flag
                  </th>
                  <th className="px-4 py-3 text-left font-medium">
                    Role &amp; Team Scope
                  </th>
                  <th className="px-4 py-3 text-left font-medium">
                    Last Sign-In
                  </th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleEntries.map((entry) => {
                  const roleTheme = getUserRoleTheme(entry.role);
                  const draft = roleDrafts[entry.entryKey] || {
                    role: entry.role,
                    teamLeaderName: entry.teamLeaderName,
                  };
                  const effectiveLeaderChoices = Array.from(
                    new Set(
                      [
                        ...leaderChoices,
                        entry.displayName,
                        draft.teamLeaderName,
                      ].filter(Boolean),
                    ),
                  );

                  const isBusy =
                    savingKey === entry.entryKey ||
                    (entry.kind === 'user' &&
                      (statusBusyUid === entry.user.uid ||
                        deletingUid === entry.user.uid));

                  if (entry.kind === 'pending_admin') {
                    return (
                      <tr key={entry.entryKey} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0 ${roleTheme.avatarBg}`}
                            >
                              {getInitials(entry.displayName, entry.subtitle)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-medium text-slate-900 truncate">
                                  {entry.displayName}
                                </p>
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded border ${roleTheme.rowAccent}`}
                                >
                                  Admin
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 truncate">
                                {entry.subtitle}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                            <Clock className="w-3.5 h-3.5" />
                            Bootstrapped
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            Never Signed In
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          Admin (Auto-assigned on first login)
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-400 whitespace-nowrap">
                          Awaiting first login
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span className="px-2 py-1 text-[11px] text-slate-400">
                            Protected
                          </span>
                        </td>
                      </tr>
                    );
                  }

                  if (
                    entry.kind === 'unlinked_agent' ||
                    entry.kind === 'unlinked_leader'
                  ) {
                    const hasDraftChange =
                      draft.role !== entry.role ||
                      (draft.role === 'team_leader' &&
                        draft.teamLeaderName !== entry.teamLeaderName);

                    return (
                      <tr
                        key={entry.entryKey}
                        className="hover:bg-slate-50/70 bg-slate-50/30"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0 ${roleTheme.avatarBg}`}
                            >
                              {getInitials(entry.displayName, entry.subtitle)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-medium text-slate-900 truncate">
                                  {entry.displayName}
                                </p>
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded border ${roleTheme.rowAccent}`}
                                >
                                  {roleTheme.label}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 truncate">
                                {entry.subtitle}
                              </p>
                              {entry.kind === 'unlinked_agent' && (
                                <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                  {entry.agentMeta}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <Clock className="w-3.5 h-3.5" />
                            Directory Record
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                            No Portal Login Yet
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {actorIsSuper ? (
                            <div className="flex flex-col gap-1.5 min-w-[170px]">
                              <select
                                value={draft.role}
                                disabled={isBusy}
                                aria-label={`Assign role for ${entry.displayName}`}
                                onChange={(e) => {
                                  const nextRole = e.target.value as UserRole;
                                  setRoleDrafts((prev) => ({
                                    ...prev,
                                    [entry.entryKey]: {
                                      role: nextRole,
                                      teamLeaderName:
                                        nextRole === 'team_leader'
                                          ? prev[entry.entryKey]?.teamLeaderName ||
                                            resolveDefaultTeamLeader(entry)
                                          : '',
                                    },
                                  }));
                                }}
                                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                <option value="super_user">Super User</option>
                                <option value="admin">Admin</option>
                                <option value="team_leader">Team Leader</option>
                                <option value="agent">Agent</option>
                              </select>

                              {draft.role === 'team_leader' && (
                                <select
                                  value={draft.teamLeaderName}
                                  disabled={isBusy}
                                  aria-label={`Team leader scope for ${entry.displayName}`}
                                  onChange={(e) => {
                                    const nextLeader = e.target.value;
                                    setRoleDrafts((prev) => ({
                                      ...prev,
                                      [entry.entryKey]: {
                                        role: draft.role,
                                        teamLeaderName: nextLeader,
                                      },
                                    }));
                                  }}
                                  className="px-2.5 py-1.5 text-xs border border-amber-200 rounded-lg bg-amber-50/40 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                >
                                  <option value="">Select Team Scope...</option>
                                  {effectiveLeaderChoices.map((leader) => (
                                    <option key={leader} value={leader}>
                                      {leader}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          ) : (
                            <div className="text-xs text-slate-700">
                              <span className="font-medium">{roleTheme.label}</span>
                              {entry.teamLeaderName && (
                                <span className="block text-[11px] text-slate-500">
                                  Scope: {entry.teamLeaderName}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-400 whitespace-nowrap">
                          Not provisioned
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {actorIsSuper ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleProvisionDirectoryEntry(entry)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                hasDraftChange
                                  ? 'text-white bg-[#0812B8] hover:bg-[#060E94]'
                                  : 'text-[#0812B8] bg-blue-50 border border-blue-200 hover:bg-blue-100'
                              }`}
                            >
                              {savingKey === entry.entryKey
                                ? 'Creating...'
                                : 'Create Login & Assign'}
                            </button>
                          ) : (
                            onRequestChange && (
                              <button
                                type="button"
                                onClick={() =>
                                  onRequestChange({
                                    category: 'user_role',
                                    targetName: entry.displayName,
                                    targetEmail: entry.subtitle,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <FileEdit className="w-3.5 h-3.5" />
                                <span>Request Change</span>
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  }

                  const u = entry.user;
                  const status = entry.status;
                  const isBootstrappedAdminAccount =
                    ADMIN_ACTIVATION_EMAILS.includes(
                      (u.email || '').trim().toLowerCase(),
                    );
                  const isLockedSuper = u.role === 'super_user' && !actorIsSuper;
                  const isProtected =
                    u.uid === actor.uid ||
                    isBootstrappedAdminAccount ||
                    (!actorIsSuper && u.role === 'super_user');
                  const canEditRole = u.uid !== actor.uid && !isLockedSuper;
                  const canDeleteAccount =
                    !isProtected &&
                    (actorIsSuper ||
                      u.role === 'agent' ||
                      u.role === 'team_leader');
                  const hasRoleChanges =
                    draft.role !== u.role ||
                    (draft.role === 'team_leader' &&
                      draft.teamLeaderName !== (u.teamLeaderName || ''));

                  return (
                    <tr
                      key={entry.entryKey}
                      className={`hover:bg-slate-50/70 ${
                        status !== 'active' ? 'bg-slate-50/40' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0 ${roleTheme.avatarBg} ${
                              status !== 'active' ? 'opacity-60' : ''
                            }`}
                          >
                            {getInitials(u.displayName, u.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-medium text-slate-900 truncate">
                                {u.displayName}
                              </p>
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded border ${roleTheme.rowAccent}`}
                              >
                                {roleTheme.label}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 truncate">
                              {u.email}
                            </p>
                            {entry.agentMeta && (
                              <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                {entry.agentMeta}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {status === 'active' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Active
                          </span>
                        ) : status === 'disabled' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <Ban className="w-3.5 h-3.5" />
                            Disabled
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <Archive className="w-3.5 h-3.5" />
                            Archived
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {entry.hasSignedIn ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <UserCheck className="w-3 h-3" />
                              Signed In
                            </span>
                            {entry.firstSignInAt ? (
                              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                                1st: {formatTimestamp(entry.firstSignInAt)}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            Never Signed In
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        {actorIsSuper ? (
                          <div className="flex flex-col gap-1.5 min-w-[170px]">
                            <select
                              value={draft.role}
                              disabled={!canEditRole || isBusy}
                              aria-label={`Assign role for ${u.displayName || u.email}`}
                              onChange={(e) => {
                                const nextRole = e.target.value as UserRole;
                                setRoleDrafts((prev) => ({
                                  ...prev,
                                  [entry.entryKey]: {
                                    role: nextRole,
                                    teamLeaderName:
                                      nextRole === 'team_leader'
                                        ? prev[entry.entryKey]?.teamLeaderName ||
                                          resolveDefaultTeamLeader(entry)
                                        : '',
                                  },
                                }));
                              }}
                              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            >
                              <option value="super_user">Super User</option>
                              <option value="admin">Admin</option>
                              <option value="team_leader">Team Leader</option>
                              <option value="agent">Agent</option>
                            </select>

                            {draft.role === 'team_leader' && (
                              <select
                                value={draft.teamLeaderName}
                                disabled={!canEditRole || isBusy}
                                aria-label={`Team leader scope for ${u.displayName || u.email}`}
                                onChange={(e) => {
                                  const nextLeader = e.target.value;
                                  setRoleDrafts((prev) => ({
                                    ...prev,
                                    [entry.entryKey]: {
                                      role: draft.role,
                                      teamLeaderName: nextLeader,
                                    },
                                  }));
                                }}
                                className="px-2.5 py-1.5 text-xs border border-amber-200 rounded-lg bg-amber-50/40 text-slate-800 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                <option value="">Select Team Scope...</option>
                                {effectiveLeaderChoices.map((leader) => (
                                  <option key={leader} value={leader}>
                                    {leader}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-700">
                            <span className="font-medium">{roleTheme.label}</span>
                            {u.teamLeaderName && (
                              <span className="block text-[11px] text-slate-500">
                                Scope: {u.teamLeaderName}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-xs font-mono tabular-nums whitespace-nowrap">
                        {u.lastSignInAt ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-800">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${roleTheme.dotBg}`}
                            />
                            {formatTimestamp(u.lastSignInAt)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Clock className="w-3 h-3" />
                            Awaiting first login
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {actorIsSuper ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canEditRole && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveExistingUser(entry)}
                                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                  hasRoleChanges
                                    ? 'text-white bg-[#0812B8] hover:bg-[#060E94]'
                                    : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                                }`}
                              >
                                {savingKey === entry.entryKey
                                  ? 'Saving...'
                                  : hasRoleChanges
                                    ? 'Assign Role'
                                    : 'Save Role'}
                              </button>
                            )}

                            {isProtected ? (
                              <span className="px-2 py-1 text-[11px] text-slate-400">
                                {isLockedSuper ? 'Super User Only' : 'Protected'}
                              </span>
                            ) : (
                              <>
                                {status === 'active' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleStatusChange(u, 'disabled')
                                    }
                                    title="Disable user access"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    <span>Disable</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleStatusChange(u, 'active')
                                    }
                                    title="Restore active user access"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>
                                      {status === 'archived'
                                        ? 'Restore'
                                        : 'Enable'}
                                    </span>
                                  </button>
                                )}

                                {status !== 'archived' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleStatusChange(u, 'archived')
                                    }
                                    title="Archive user account"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                    <span>Archive</span>
                                  </button>
                                )}

                                {canDeleteAccount && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setDeleteTarget(u)}
                                    title="Delete user account"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        ) : u.uid === actor.uid || isProtected ? (
                          <span className="px-2 py-1 text-[11px] text-slate-400">
                            View Only
                          </span>
                        ) : (
                          onRequestChange && (
                            <button
                              type="button"
                              onClick={() =>
                                onRequestChange({
                                  category: 'user_role',
                                  user: u,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <FileEdit className="w-3.5 h-3.5" />
                              <span>Request Change</span>
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add User / Assign Role Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-slate-900">
                <UserPlus className="w-4 h-4 text-[#0812B8] shrink-0" />
                <h3 className="text-sm font-semibold">
                  Create User &amp; Assign Role
                </h3>
              </div>
              <button
                type="button"
                disabled={creatingUser}
                onClick={() => setAddModalOpen(false)}
                aria-label="Close add user modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateNewUser} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="e.g. Innocent Chauke"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Portal Username or Email (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={newLoginOrEmail}
                  onChange={(e) => setNewLoginOrEmail(e.target.value)}
                  placeholder="Auto-generated from name if left blank"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Role <span className="text-red-600">*</span>
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {actorIsSuper && <option value="super_user">Super User</option>}
                  <option value="admin">Admin</option>
                  <option value="team_leader">Team Leader</option>
                  <option value="agent">Agent</option>
                </select>
              </div>

              {newRole === 'team_leader' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Team Leader Scope <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={newTeamLeaderName}
                    onChange={(e) => setNewTeamLeaderName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select Team Scope...</option>
                    {Array.from(
                      new Set(
                        [...leaderChoices, newDisplayName.trim()].filter(Boolean),
                      ),
                    ).map((leader) => (
                      <option key={leader} value={leader}>
                        {leader}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={creatingUser}
                  onClick={() => setAddModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{creatingUser ? 'Creating...' : 'Create & Assign Role'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <Trash2 className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Delete User Account
                </h3>
              </div>
              <button
                type="button"
                disabled={deletingUid !== null}
                onClick={() => setDeleteTarget(null)}
                aria-label="Close delete user dialog"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-slate-700 leading-relaxed">
                Are you sure you want to permanently delete the platform user record for{' '}
                <span className="font-semibold text-slate-900">
                  {deleteTarget.displayName}
                </span>{' '}
                ({deleteTarget.email})?
              </p>
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                Deleting removes their user profile and role assignment from the ledger. If you want to permanently block portal sign-in while keeping their history, use <span className="font-medium text-slate-700">Disable</span> or <span className="font-medium text-slate-700">Archive</span> instead.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingUid !== null}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingUid !== null}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deletingUid ? 'Deleting...' : 'Delete User'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
      {purgeArchivedOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <Trash2 className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Delete All Archived Records
                </h3>
              </div>
              <button
                type="button"
                disabled={purgingArchived}
                onClick={() => setPurgeArchivedOpen(false)}
                aria-label="Close delete archived dialog"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-slate-700 leading-relaxed">
                Permanently delete all{' '}
                <span className="font-semibold text-slate-900">
                  {counts.archived}
                </span>{' '}
                archived user record{counts.archived === 1 ? '' : 's'}
                {inactiveAgentCount > 0
                  ? ` and ${inactiveAgentCount} inactive agent record${inactiveAgentCount === 1 ? '' : 's'}`
                  : ''}
                ?
              </p>
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                Active users, Team Leaders, and protected Administrator accounts will not be affected. This action cannot be undone.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={purgingArchived}
                onClick={() => setPurgeArchivedOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={purgingArchived}
                onClick={() => void handleConfirmPurgeArchived()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {purgingArchived ? 'Deleting...' : 'Delete All Archived'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
