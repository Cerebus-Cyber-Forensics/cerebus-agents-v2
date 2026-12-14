import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteMtnDraftApplication,
  formatMtnTimestamp,
  listMtnApplications,
} from '../../services/mtnApplicationsStore';
import type {
  AgentRecord,
  MonthlyConfirmation,
  UserAccount,
} from '../../types';
import {
  CEREBUS_DEALER_CODE,
  type PersistedMtnApplication,
} from '../../types/mtnOnboarding';
import { getAgentFullName } from '../../utils/cycleUtils';
import type { ExpandedPhotoTarget } from '../PhotoLightboxModal';

export type MtnDashboardTab = 'applications' | 'roster';

interface MtnApplicationsDashboardProps {
  actor: UserAccount;
  agents: AgentRecord[];
  confirmations: MonthlyConfirmation[];
  activeCycle: string;
  activeTab: MtnDashboardTab;
  onTabChange: (tab: MtnDashboardTab) => void;
  onResumeDraft: (app: PersistedMtnApplication) => void;
  onStartWithAgent: (agent: AgentRecord) => void;
  onExpandPhoto?: (photo: ExpandedPhotoTarget) => void;
}

type StatusFilter = 'all' | 'draft' | 'submitted';
type RosterFilter = 'all' | 'compliant' | 'attention';

const STEP_LABELS: Record<string, string> = {
  's-agent': 'Step 1 · Agent Details',
  's-sim': 'Step 2 · SIM Selection',
  's-otp': 'Step 2 · OTP Verification',
  's-role': 'Step 3 · Role Type',
  's-personal': 'Step 4 · Personal Details',
  's-verify-method': 'Step 4 · Verification Method',
  's-take-photo': 'Step 4 · Camera Capture',
  's-upload-id': 'Step 4 · ID Upload',
  's-review-photo': 'Step 4 · Photo Review',
  's-business': 'Step 5 · Business Details',
  's-success': 'Completed',
};

function isAgentBlocked(agent: AgentRecord): boolean {
  return agent.status === 'inactive';
}

function getAgentComplianceLabel(agent: AgentRecord): string {
  if (agent.status === 'inactive') return 'Inactive';
  if (agent.docsAdminConfirmed && agent.docsSuperConfirmed) {
    return 'Docs Verified';
  }
  if (agent.status === 'pending_review') return 'Pending Review';
  return 'Active';
}

export function MtnApplicationsDashboard({
  actor,
  agents,
  confirmations,
  activeCycle,
  activeTab,
  onTabChange,
  onResumeDraft,
  onStartWithAgent,
  onExpandPhoto,
}: MtnApplicationsDashboardProps) {
  const [applications, setApplications] = useState<PersistedMtnApplication[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState<string>('');
  const [selected, setSelected] = useState<PersistedMtnApplication | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [rosterSearch, setRosterSearch] = useState<string>('');

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const rows = await listMtnApplications(actor);
      setApplications(rows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load applications.',
      );
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const metrics = useMemo(() => {
    const total = applications.length;
    const drafts = applications.filter((a) => a.status === 'draft').length;
    const submitted = applications.filter((a) => a.status === 'submitted').length;
    const liveCount = applications.filter((a) => a.gatewayMode === 'live').length;
    return { total, drafts, submitted, liveCount };
  }, [applications]);

  const rosterMetrics = useMemo(() => {
    const total = agents.length;
    const flagged = agents.filter(
      (a) => a.status === 'inactive' || a.status === 'pending_review',
    ).length;
    const compliant = total - flagged;
    return { total, compliant, flagged };
  }, [agents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((app) => {
      if (filter !== 'all' && app.status !== filter) return false;
      if (!q) return true;
      const haystack = [
        app.id,
        app.applicationRef,
        app.businessName,
        app.firstName,
        app.surname,
        app.personalEmail,
        app.email,
        app.oracleNumber,
        app.agentNumber,
        app.cerebusAgentCode,
        app.refNumber,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [applications, filter, search]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return agents.filter((agent) => {
      const needsAttention =
        agent.status === 'inactive' || agent.status === 'pending_review';
      if (rosterFilter === 'compliant' && needsAttention) return false;
      if (rosterFilter === 'attention' && !needsAttention) return false;
      if (!q) return true;
      const fullName = getAgentFullName(agent);
      const haystack = [
        agent.cerebusAgentCode,
        fullName,
        agent.emailAddress,
        agent.email,
        agent.cerebusTeamLeader,
        agent.geographicArea,
        agent.status,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [agents, rosterFilter, rosterSearch]);

  const handleDelete = async (id: string) => {
    try {
      await deleteMtnDraftApplication(id);
      setApplications((prev) => prev.filter((item) => item.id !== id));
      if (selected?.id === id) setSelected(null);
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg('Could not delete draft application.');
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8">
      {/* Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 font-medium mb-1">
            Agent Workspace · Dealer {CEREBUS_DEALER_CODE}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {activeTab === 'applications'
              ? 'Onboarding Applications'
              : 'Cerebus Agent Roster'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Workspace Section Switcher */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onTabChange('applications')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'applications'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Applications
            </button>
            <button
              type="button"
              onClick={() => onTabChange('roster')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'roster'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Agent Roster ({agents.length})
            </button>
          </div>

          {activeTab === 'applications' && (
            <button
              type="button"
              onClick={() => void loadApplications()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold border border-slate-300 rounded-lg text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          )}
        </div>
      </div>

      {activeTab === 'applications' ? (
        <>
          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-5 pr-6">
              <div className="text-xs font-medium text-slate-500">
                Total Records
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.total}
              </div>
            </div>
            <div className="py-5 lg:px-6">
              <div className="text-xs font-medium text-slate-500">
                Saved Drafts
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {metrics.drafts}
              </div>
            </div>
            <div className="py-5 pr-6 lg:px-6">
              <div className="text-xs font-medium text-slate-500">Submitted</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {metrics.submitted}
              </div>
            </div>
            <div className="py-5 lg:pl-6">
              <div className="text-xs font-medium text-slate-500">
                Live MTN Gateway
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.liveCount}
              </div>
            </div>
          </div>

          {/* Toolbar: Segmented Filter + Search */}
          <div className="py-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: `All (${metrics.total})` },
                  { id: 'draft', label: `Drafts (${metrics.drafts})` },
                  { id: 'submitted', label: `Submitted (${metrics.submitted})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search business, customer, agent, or ref…"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-slate-900 bg-white"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="mb-4 p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          {/* Table States: Loading / Empty / Populated */}
          {loading ? (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
              {[1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="h-11 px-4 border-b last:border-b-0 border-slate-100 flex items-center gap-4"
                >
                  <div className="h-3.5 w-40 bg-slate-100 rounded" />
                  <div className="h-3.5 w-32 bg-slate-100 rounded" />
                  <div className="h-3.5 w-24 bg-slate-100 rounded ml-auto" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="border border-slate-200 rounded-lg py-16 px-6 text-center bg-white">
              <h2 className="text-lg font-bold text-slate-900 mb-1">
                {applications.length === 0
                  ? 'No onboarding applications yet'
                  : 'No matching records'}
              </h2>
              <p className="text-sm text-slate-500">
                {applications.length === 0
                  ? 'Start a new MTN Business Prepaid registration or save a draft to track it here.'
                  : 'Try adjusting your status filter or search query.'}
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Business / Applicant</th>
                    <th className="py-3 px-4">Agent &amp; Channel</th>
                    <th className="py-3 px-4">Progress / Ref</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filtered.map((app) => {
                    const applicantName =
                      [app.firstName, app.surname].filter(Boolean).join(' ') ||
                      app.email ||
                      'Unnamed Applicant';
                    const agentId =
                      app.agentType === 'internal'
                        ? `Oracle ${app.oracleNumber || '—'}`
                        : app.cerebusAgentCode || app.agentNumber
                          ? `Agent ${app.cerebusAgentCode || app.agentNumber}`
                          : 'Not selected';

                    return (
                      <tr
                        key={app.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {app.businessName || applicantName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {app.businessName
                              ? applicantName
                              : app.roleType || 'Role pending'}{' '}
                            ·{' '}
                            {app.simType === 'business'
                              ? 'Business SIM'
                              : app.simType === 'personal'
                                ? 'Personal SIM'
                                : 'SIM pending'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-slate-900 tabular-nums">
                            {agentId}
                          </div>
                          <div className="text-xs text-slate-500">
                            Dealer{' '}
                            {app.internalDealerCode ||
                              app.externalDealerCode ||
                              CEREBUS_DEALER_CODE}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-slate-900 tabular-nums">
                            {app.applicationRef || app.id}
                          </div>
                          <div className="text-xs text-slate-500">
                            {STEP_LABELS[app.currentStep] ?? app.currentStep}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {app.status === 'submitted' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Submitted ({app.gatewayMode})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              Draft
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatMtnTimestamp(app.updatedAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {app.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => onResumeDraft(app)}
                                className="px-3 py-1.5 text-xs font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-md cursor-pointer"
                              >
                                Resume
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelected(app)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View
                            </button>
                            {app.status === 'draft' &&
                              (confirmDeleteId === app.id ? (
                                <span className="inline-flex items-center gap-1.5 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(app.id)}
                                    className="font-bold text-red-600 hover:underline cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-slate-500 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(app.id)}
                                  aria-label="Delete draft"
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          {/* CEREBUS AGENT ROSTER TAB (LIVE ACTIVE LEDGER) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-5 pr-6">
              <div className="text-xs font-medium text-slate-500">
                Ledger Agents
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {rosterMetrics.total}
              </div>
            </div>
            <div className="py-5 lg:px-6">
              <div className="text-xs font-medium text-slate-500">Active</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {rosterMetrics.compliant}
              </div>
            </div>
            <div className="py-5 pr-6 lg:px-6">
              <div className="text-xs font-medium text-slate-500">
                Attention Needed
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {rosterMetrics.flagged}
              </div>
            </div>
            <div className="py-5 lg:pl-6">
              <div className="text-xs font-medium text-slate-500">
                Ledger Connection
              </div>
              <div className="text-sm font-semibold text-emerald-700 mt-2 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Live Cerebus Sync
              </div>
            </div>
          </div>

          <div className="py-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: `All (${rosterMetrics.total})` },
                  {
                    id: 'compliant',
                    label: `Active (${rosterMetrics.compliant})`,
                  },
                  {
                    id: 'attention',
                    label: `Flagged (${rosterMetrics.flagged})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRosterFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rosterFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search agent code, name, TL, region…"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-slate-900 bg-white"
              />
            </div>
          </div>

          {filteredRoster.length === 0 ? (
            <div className="border border-slate-200 rounded-lg py-16 px-6 text-center bg-white">
              <h2 className="text-lg font-bold text-slate-900 mb-1">
                {agents.length === 0
                  ? 'No registered agents found'
                  : 'No matching agents'}
              </h2>
              <p className="text-sm text-slate-500">
                Try adjusting your search or filter criteria.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Agent</th>
                    <th className="py-3 px-4">Team Leader &amp; Region</th>
                    <th className="py-3 px-4">Compliance</th>
                    <th className="py-3 px-4">Banking ({activeCycle})</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredRoster.map((agent) => {
                    const blocked = isAgentBlocked(agent);
                    const fullName = getAgentFullName(agent);
                    const initials = fullName
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0] || '')
                      .join('')
                      .toUpperCase();
                    const cycleConf = confirmations.find(
                      (c) =>
                        c.agentId === agent.agentId &&
                        c.cycleMonth === activeCycle,
                    );
                    const bankLabel = cycleConf
                      ? cycleConf.verificationStatus === 'verified'
                        ? 'Verified'
                        : cycleConf.verificationStatus === 'admin_verified'
                          ? 'Admin Verified'
                          : cycleConf.verificationStatus === 'rejected'
                            ? 'Rejected'
                            : 'Confirmed'
                      : 'Pending';

                    return (
                      <tr
                        key={agent.agentId}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            {agent.photoThumbUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onExpandPhoto?.({
                                    title: `${fullName} (${agent.cerebusAgentCode})`,
                                    subtitle: agent.cerebusTeamLeader,
                                    docId: agent.photoDocId,
                                    fallbackThumbUrl: agent.photoThumbUrl,
                                    fileName: agent.photoDocName,
                                  })
                                }
                                className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 shrink-0 cursor-pointer"
                              >
                                <img
                                  src={agent.photoThumbUrl}
                                  alt={fullName}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-600 shrink-0">
                                {initials || 'AG'}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                                  {agent.cerebusAgentCode}
                                </span>
                                <span className="font-semibold text-slate-900 truncate">
                                  {fullName}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                {agent.emailAddress || agent.email || 'No email'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {agent.cerebusTeamLeader || '—'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {agent.geographicArea || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {blocked ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              {getAgentComplianceLabel(agent)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              {getAgentComplianceLabel(agent)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-xs font-semibold text-slate-900">
                            {bankLabel}
                          </div>
                          <div className="text-xs text-slate-500 truncate max-w-[180px]">
                            {agent.bankNameAndCode || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={blocked}
                            onClick={() => onStartWithAgent(agent)}
                            className="px-3 py-1.5 text-xs font-bold bg-[#FFCB05] hover:bg-[#F5B700] disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-[#1A1A1A] rounded-md cursor-pointer"
                          >
                            Start Onboarding
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Detail Slide-over Drawer */}
      {selected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  {selected.id}
                </div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {selected.businessName ||
                    [selected.firstName, selected.surname]
                      .filter(Boolean)
                      .join(' ') ||
                    'Application Record'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close detail drawer"
                className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-sm">
              <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Status</div>
                  <div className="font-semibold text-slate-900 capitalize mt-0.5">
                    {selected.status} · {selected.gatewayMode}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">MTN Reference</div>
                  <div className="font-mono text-slate-900 mt-0.5">
                    {selected.applicationRef || 'Pending submission'}
                  </div>
                </div>
              </div>

              <div className="space-y-2 pb-5 border-b border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Agent &amp; SIM
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500">Agent Type:</span>{' '}
                    <span className="font-medium capitalize">
                      {selected.agentType || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Agent ID:</span>{' '}
                    <span className="font-mono">
                      {selected.cerebusAgentCode ||
                        selected.oracleNumber ||
                        selected.agentNumber ||
                        '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Dealer Code:</span>{' '}
                    <span className="font-mono">
                      {selected.internalDealerCode ||
                        selected.externalDealerCode ||
                        CEREBUS_DEALER_CODE}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Session ID:</span>{' '}
                    <span className="font-mono text-xs">
                      {selected.dailySessionId || '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pb-5 border-b border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Customer &amp; Identification
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500">Role:</span>{' '}
                    <span className="font-medium capitalize">
                      {selected.roleType || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Name:</span>{' '}
                    <span className="font-medium">
                      {[selected.firstName, selected.surname]
                        .filter(Boolean)
                        .join(' ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Email:</span>{' '}
                    <span className="font-medium">
                      {selected.personalEmail || selected.email || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Phone:</span>{' '}
                    <span className="font-mono">
                      {selected.phoneNumber || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">ID Type:</span>{' '}
                    <span className="font-medium">{selected.idType || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">ID Number:</span>{' '}
                    <span className="font-mono">{selected.idNumber || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Business &amp; Documents
                </h3>
                <div className="space-y-1.5">
                  <div>
                    <span className="text-slate-500">Business Name:</span>{' '}
                    <span className="font-medium">
                      {selected.businessName || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">MTN Business Ref:</span>{' '}
                    <span className="font-mono">{selected.refNumber || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">ID Document:</span>{' '}
                    <span className="font-mono text-xs">
                      {selected.idFileName || 'None'}
                      {selected.idDocumentId ? ` (${selected.idDocumentId})` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Proof of Employment:</span>{' '}
                    <span className="font-mono text-xs">
                      {selected.employmentFileName || 'None'}
                      {selected.employmentDocId
                        ? ` (${selected.employmentDocId})`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3">
              {selected.status === 'draft' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selected;
                    setSelected(null);
                    onResumeDraft(target);
                  }}
                  className="px-5 py-2.5 text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-full cursor-pointer"
                >
                  Resume draft
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-5 py-2.5 text-sm font-semibold border border-slate-300 rounded-full text-slate-900 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
