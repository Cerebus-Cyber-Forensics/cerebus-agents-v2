import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  KeyRound,
  Search,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AGENT_LOGIN_DOMAIN,
  AgentRecord,
  GEOGRAPHIC_AREAS,
  isPrimarySuperUserAccount,
  isSuperUser,
  OFFICIAL_TEAM_LEADERS,
  SignupDetailsRecord,
  SignupSource,
  UserAccount,
} from '../types';
import { formatTimestamp, getAgentFullName, toMillis } from '../utils/cycleUtils';
import { ExpandedPhotoTarget } from './PhotoLightboxModal';

interface SignupDetailsViewProps {
  agents: AgentRecord[];
  signupDetails: SignupDetailsRecord[];
  platformUsers: UserAccount[];
  actor: UserAccount;
  onViewSignupDetails: (agent: AgentRecord) => void;
  onViewDossier: (agent: AgentRecord) => void;
  onExpandPhoto: (photo: ExpandedPhotoTarget) => void;
  onToast?: (message: string) => void;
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

function getSourceBadge(source?: SignupSource) {
  if (source === 'public_signup') {
    return {
      label: 'Public Link',
      className: 'bg-blue-50 text-[#0812B8] border-blue-200',
    };
  }
  if (source === 'self_signup') {
    return {
      label: 'Self-Signup',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (source === 'staff_onboarded') {
    return {
      label: 'Staff Onboarded',
      className: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  return {
    label: 'Registered',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  };
}

export function SignupDetailsView({
  agents,
  signupDetails,
  platformUsers,
  actor,
  onViewSignupDetails,
  onViewDossier,
  onExpandPhoto,
  onToast,
}: SignupDetailsViewProps) {
  const actorIsSuper =
    isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);
  const actorIsTeamLeader = actor.role === 'team_leader';

  const [searchTerm, setSearchTerm] = useState('');
  const [leaderFilter, setLeaderFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | SignupSource>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scopedAgents = useMemo(() => {
    if (actorIsSuper) return agents;
    if (actorIsTeamLeader) {
      if (!actor.teamLeaderName) return [];
      return agents.filter(
        (a) => a.cerebusTeamLeader === actor.teamLeaderName,
      );
    }
    return [];
  }, [agents, actorIsSuper, actorIsTeamLeader, actor.teamLeaderName]);

  const signupMap = useMemo(() => {
    const map = new Map<string, SignupDetailsRecord>();
    for (const rec of signupDetails) {
      map.set(rec.agentId, rec);
    }
    return map;
  }, [signupDetails]);

  const userByUidMap = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const u of platformUsers) {
      map.set(u.uid, u);
      if (u.linkedAgentId) {
        map.set(`agent:${u.linkedAgentId}`, u);
      }
    }
    return map;
  }, [platformUsers]);

  const areas = useMemo(
    () =>
      Array.from(
        new Set([
          ...GEOGRAPHIC_AREAS,
          ...scopedAgents.map((a) => a.geographicArea).filter(Boolean),
        ]),
      ),
    [scopedAgents],
  );

  const leaders = useMemo(
    () =>
      Array.from(
        new Set([
          ...OFFICIAL_TEAM_LEADERS,
          ...scopedAgents.map((a) => a.cerebusTeamLeader).filter(Boolean),
        ]),
      ).sort(),
    [scopedAgents],
  );

  const enrichedRows = useMemo(() => {
    return scopedAgents
      .map((agent) => {
        const detail = signupMap.get(agent.agentId) || null;
        const linkedUser =
          userByUidMap.get(agent.ownerUid) ||
          userByUidMap.get(`agent:${agent.agentId}`) ||
          null;
        const loginUsername =
          detail?.loginUsername || deriveUsernameFromEmail(linkedUser?.email);
        const signedUpAt = detail?.createdAt || agent.timestamp;
        return {
          agent,
          detail,
          linkedUser,
          loginUsername,
          signedUpAt,
          fullName: getAgentFullName(agent),
        };
      })
      .sort((a, b) => toMillis(b.signedUpAt) - toMillis(a.signedUpAt));
  }, [scopedAgents, signupMap, userByUidMap]);

  const filteredRows = useMemo(() => {
    const tokens = searchTerm
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return enrichedRows.filter((row) => {
      if (
        actorIsSuper &&
        leaderFilter !== 'all' &&
        row.agent.cerebusTeamLeader !== leaderFilter
      ) {
        return false;
      }
      if (areaFilter !== 'all' && row.agent.geographicArea !== areaFilter) {
        return false;
      }
      if (sourceFilter !== 'all' && row.detail?.signupSource !== sourceFilter) {
        return false;
      }
      if (tokens.length === 0) return true;

      const haystack = [
        row.agent.cerebusAgentCode,
        row.fullName,
        row.agent.emailAddress,
        row.agent.email,
        row.agent.cellphoneNumber,
        row.agent.idPassportNumber,
        row.agent.cerebusTeamLeader,
        row.agent.geographicArea,
        row.loginUsername,
        row.detail?.submittedByName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return tokens.every((t) => haystack.includes(t));
    });
  }, [
    enrichedRows,
    actorIsSuper,
    leaderFilter,
    areaFilter,
    sourceFilter,
    searchTerm,
  ]);

  const stats = useMemo(() => {
    let publicCount = 0;
    let staffOrSelfCount = 0;
    let signedInCount = 0;
    let withCredentialsCount = 0;

    for (const row of enrichedRows) {
      if (row.detail?.signupSource === 'public_signup') {
        publicCount += 1;
      } else if (row.detail?.signupSource) {
        staffOrSelfCount += 1;
      }
      if (row.linkedUser?.hasSignedIn) {
        signedInCount += 1;
      }
      if (row.detail?.initialTempPassword || row.loginUsername) {
        withCredentialsCount += 1;
      }
    }

    return {
      total: enrichedRows.length,
      publicCount,
      staffOrSelfCount,
      signedInCount,
      withCredentialsCount,
    };
  }, [enrichedRows]);

  const hasActiveFilters =
    searchTerm.trim().length > 0 ||
    (actorIsSuper && leaderFilter !== 'all') ||
    areaFilter !== 'all' ||
    sourceFilter !== 'all';

  const handleCopyUsername = (agentId: string, username: string) => {
    if (!username) return;
    void navigator.clipboard.writeText(username).then(() => {
      setCopiedId(agentId);
      onToast?.(`Copied username "${username}" to clipboard.`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === agentId ? null : prev));
      }, 2000);
    });
  };

  if (!actorIsSuper && !actorIsTeamLeader) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Agent Signup Details
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {actorIsSuper
              ? 'Full signup records, portal login usernames, temporary onboarding credentials, and sign-in status across all teams.'
              : `Scoped to your assigned team (${actor.teamLeaderName || 'Unassigned'}). Review signup details, portal usernames, and onboarding records for your agents.`}
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Signed Up</span>
            <Users className="w-4 h-4 text-[#0812B8]" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {stats.total}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {actorIsSuper ? 'All Cerebus teams' : actor.teamLeaderName}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Public Link Signups</span>
            <UserCheck className="w-4 h-4 text-[#0812B8]" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {stats.publicCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Registered via shareable onboarding URL
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Portal Logins Tracked</span>
            <KeyRound className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {stats.withCredentialsCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Agents with captured username or login
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>
              {actorIsSuper ? 'Signed In to Portal' : 'Staff / Self Onboarded'}
            </span>
            <Eye className="w-4 h-4 text-slate-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {actorIsSuper ? stats.signedInCount : stats.staffOrSelfCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {actorIsSuper
              ? 'Confirmed portal login activity'
              : 'Submitted by staff or self-service'}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div
            className={
              actorIsSuper ? 'md:col-span-5 relative' : 'md:col-span-6 relative'
            }
          >
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search agent name, code, username, email, phone, or ID..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {actorIsSuper && (
            <div className="md:col-span-3">
              <select
                value={leaderFilter}
                onChange={(e) => setLeaderFilter(e.target.value)}
                aria-label="Filter by team leader"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">All Team Leaders</option>
                {leaders.map((leader) => (
                  <option key={leader} value={leader}>
                    {leader}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={actorIsSuper ? 'md:col-span-2' : 'md:col-span-3'}>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              aria-label="Filter by sales area"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Sales Areas</option>
              {areas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>

          <div className={actorIsSuper ? 'md:col-span-2' : 'md:col-span-3'}>
            <select
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as 'all' | SignupSource)
              }
              aria-label="Filter by signup channel"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Channels</option>
              <option value="public_signup">Public Link</option>
              <option value="staff_onboarded">Staff Onboarded</option>
              <option value="self_signup">Self-Signup</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing{' '}
            <strong className="text-slate-900 tabular-nums">
              {filteredRows.length}
            </strong>{' '}
            of{' '}
            <strong className="text-slate-900 tabular-nums">
              {enrichedRows.length}
            </strong>{' '}
            signed-up agents
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setLeaderFilter('all');
                setAreaFilter('all');
                setSourceFilter('all');
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0812B8] hover:underline cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-900">
              No matching agent signup records found
            </p>
            <p className="text-xs text-slate-500">
              {scopedAgents.length === 0
                ? 'Agents assigned to your team will appear here once registered.'
                : 'Try adjusting your search or filter selections.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4">Team Leader &amp; Area</th>
                  <th className="py-3 px-4">Portal Login</th>
                  <th className="py-3 px-4">Signup Channel &amp; Date</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredRows.map(
                  ({
                    agent,
                    detail,
                    linkedUser,
                    loginUsername,
                    signedUpAt,
                    fullName,
                  }) => {
                    const sourceBadge = getSourceBadge(detail?.signupSource);
                    return (
                      <tr
                        key={agent.agentId}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3 min-w-[200px]">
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
                                className="rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#0812B8]"
                              >
                                {agent.photoThumbUrl ? (
                                  <img
                                    src={agent.photoThumbUrl}
                                    alt={fullName}
                                    className="w-9 h-9 object-cover"
                                  />
                                ) : (
                                  <div className="w-9 h-9 flex items-center justify-center text-slate-400">
                                    <User className="w-4 h-4" />
                                  </div>
                                )}
                              </button>
                            ) : (
                              <div className="w-9 h-9 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                <User className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">
                                {fullName}
                              </p>
                              <p className="text-xs font-mono tabular-nums text-slate-500">
                                {agent.cerebusAgentCode}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="text-sm text-slate-900">
                            {agent.cerebusTeamLeader}
                          </p>
                          <p className="text-xs text-slate-500">
                            {agent.geographicArea}
                          </p>
                        </td>

                        <td className="py-3.5 px-4">
                          {loginUsername ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-slate-900">
                                {loginUsername}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyUsername(
                                    agent.agentId,
                                    loginUsername,
                                  )
                                }
                                title="Copy username"
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                {copiedId === agent.agentId ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">
                              Open modal to view
                            </span>
                          )}
                          <div className="flex items-center gap-2 mt-0.5">
                            {linkedUser ? (
                              <span
                                className={`text-[11px] font-medium ${
                                  linkedUser.hasSignedIn
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {linkedUser.hasSignedIn
                                  ? 'Signed In'
                                  : 'Not Signed In Yet'}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                {detail?.initialTempPassword
                                  ? 'Temp password saved'
                                  : 'Portal linked'}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded border ${sourceBadge.className}`}
                          >
                            {sourceBadge.label}
                          </span>
                          <p className="text-xs font-mono tabular-nums text-slate-500 mt-1">
                            {formatTimestamp(signedUpAt)}
                          </p>
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="text-xs text-slate-900 truncate max-w-[190px]">
                            {agent.emailAddress || agent.email}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            {agent.cellphoneNumber}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onViewSignupDetails(agent)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>View Login Credentials</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onViewDossier(agent)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            >
                              Dossier
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
