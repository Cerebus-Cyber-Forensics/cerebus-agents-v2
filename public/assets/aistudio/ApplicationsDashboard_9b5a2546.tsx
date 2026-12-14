import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Eye,
  FilePlus2,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteDraftApplication,
  formatTimestamp,
  listApplications,
} from '../services/applicationsStore';
import {
  clearCerebusProjectConfig,
  fetchCerebusAgentRoster,
  saveCerebusProjectConfig,
  type FetchCerebusRosterResult,
} from '../services/cerebusClient';
import type { CerebusAgentRecord, PersistedApplication } from '../types/onboarding';

interface ApplicationsDashboardProps {
  onResumeDraft: (app: PersistedApplication) => void;
  onNewApplication: () => void;
  onStartWithAgent: (agent: CerebusAgentRecord) => void;
}

type DashboardTab = 'applications' | 'roster';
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

const BLOCKED_STATES = new Set(['suspended', 'blocked', 'inactive', 'non-compliant', 'revoked']);

export function ApplicationsDashboard({
  onResumeDraft,
  onNewApplication,
  onStartWithAgent,
}: ApplicationsDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('applications');

  // Applications state
  const [applications, setApplications] = useState<PersistedApplication[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState<string>('');
  const [selected, setSelected] = useState<PersistedApplication | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Cerebus Agent Roster state
  const [rosterLoading, setRosterLoading] = useState<boolean>(false);
  const [rosterConfigured, setRosterConfigured] = useState<boolean | null>(null);
  const [rosterConfigSource, setRosterConfigSource] = useState<'env' | 'saved' | 'none'>('none');
  const [rosterPermissionDenied, setRosterPermissionDenied] = useState<boolean>(false);
  const [rosterProjectId, setRosterProjectId] = useState<string>('');
  const [rosterDatabaseId, setRosterDatabaseId] = useState<string>('(default)');
  const [rosterCollection, setRosterCollection] = useState<string>('agents');
  const [rosterError, setRosterError] = useState<string>('');
  const [rosterAgents, setRosterAgents] = useState<CerebusAgentRecord[]>([]);
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [rosterSearch, setRosterSearch] = useState<string>('');

  // Admin Cerebus connection form state
  const [showConfigEditor, setShowConfigEditor] = useState<boolean>(false);
  const [cfgProjectId, setCfgProjectId] = useState<string>('');
  const [cfgDatabaseId, setCfgDatabaseId] = useState<string>('(default)');
  const [cfgCollection, setCfgCollection] = useState<string>('agents');
  const [cfgSnippet, setCfgSnippet] = useState<string>('');
  const [showSnippetBox, setShowSnippetBox] = useState<boolean>(false);
  const [cfgSaving, setCfgSaving] = useState<boolean>(false);
  const [cfgError, setCfgError] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  const applyRosterResponse = useCallback((res: FetchCerebusRosterResult) => {
    setRosterConfigured(res.configured);
    setRosterConfigSource(res.configSource ?? (res.configured ? 'env' : 'none'));
    setRosterPermissionDenied(Boolean(res.permissionDenied));
    setRosterProjectId(res.projectId ?? '');
    setRosterDatabaseId(res.databaseId ?? '(default)');
    setRosterCollection(res.collection ?? 'agents');
    setRosterAgents(res.agents);
    setRosterError(res.error ?? '');
    if (res.projectId) setCfgProjectId(res.projectId);
    if (res.databaseId) setCfgDatabaseId(res.databaseId);
    if (res.collection) setCfgCollection(res.collection);
  }, []);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const rows = await listApplications();
      setApplications(rows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load applications.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRoster = useCallback(async () => {
    setRosterLoading(true);
    setRosterError('');
    try {
      const res = await fetchCerebusAgentRoster();
      applyRosterResponse(res);
    } catch {
      setRosterError('Unable to sync Cerebus agent roster.');
    } finally {
      setRosterLoading(false);
    }
  }, [applyRosterResponse]);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExtractFromSnippet = (raw: string) => {
    setCfgSnippet(raw);
    const projectMatch = raw.match(/["']?projectId["']?\s*:\s*["']([a-z0-9-]+)["']/i);
    if (projectMatch?.[1]) {
      setCfgProjectId(projectMatch[1].trim().toLowerCase());
      setCfgError('');
    }
    const dbMatch = raw.match(
      /["']?(?:firestoreDatabaseId|databaseId)["']?\s*:\s*["']([^"']+)["']/i
    );
    if (dbMatch?.[1]) {
      setCfgDatabaseId(dbMatch[1].trim());
    }
  };

  const handleSaveCerebusConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cfgSaving) return;
    setCfgError('');
    setCfgSaving(true);
    try {
      const res = await saveCerebusProjectConfig({
        projectId: cfgProjectId.trim(),
        databaseId: cfgDatabaseId.trim() || '(default)',
        collection: cfgCollection.trim() || 'agents',
      });
      if (!res.ok && !res.permissionDenied && res.error) {
        setCfgError(res.error);
        return;
      }
      applyRosterResponse(res);
      setShowConfigEditor(false);
      setCfgSnippet('');
      setShowSnippetBox(false);
    } catch {
      setCfgError('Could not save Cerebus project details.');
    } finally {
      setCfgSaving(false);
    }
  };

  const handleClearCerebusConfig = async () => {
    if (cfgSaving) return;
    setCfgSaving(true);
    setCfgError('');
    try {
      const res = await clearCerebusProjectConfig();
      applyRosterResponse(res);
      setCfgProjectId('');
      setShowConfigEditor(false);
    } finally {
      setCfgSaving(false);
    }
  };

  useEffect(() => {
    void loadApplications();
    void loadRoster();
  }, [loadApplications, loadRoster]);

  const metrics = useMemo(() => {
    const total = applications.length;
    const drafts = applications.filter((a) => a.status === 'draft').length;
    const submitted = applications.filter((a) => a.status === 'submitted').length;
    const liveCount = applications.filter((a) => a.gatewayMode === 'live').length;
    return { total, drafts, submitted, liveCount };
  }, [applications]);

  const rosterMetrics = useMemo(() => {
    const total = rosterAgents.length;
    const flagged = rosterAgents.filter((a) => BLOCKED_STATES.has(a.complianceStatus)).length;
    const compliant = total - flagged;
    return { total, compliant, flagged };
  }, [rosterAgents]);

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
        app.refNumber,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [applications, filter, search]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return rosterAgents.filter((agent) => {
      const isBlocked = BLOCKED_STATES.has(agent.complianceStatus);
      if (rosterFilter === 'compliant' && isBlocked) return false;
      if (rosterFilter === 'attention' && !isBlocked) return false;
      if (!q) return true;
      const haystack = [
        agent.agentCode,
        agent.fullName,
        agent.email,
        agent.dealerCode,
        agent.complianceStatus,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rosterAgents, rosterFilter, rosterSearch]);

  const handleDelete = async (id: string) => {
    try {
      await deleteDraftApplication(id);
      setApplications((prev) => prev.filter((item) => item.id !== id));
      if (selected?.id === id) setSelected(null);
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg('Could not delete draft application.');
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8">
      {/* Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 font-medium mb-1">
            Agent Workspace · Dealer 1251511
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1A1A] tracking-tight">
            {activeTab === 'applications' ? 'Onboarding Applications' : 'Cerebus Agent Roster'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Workspace Section Switcher */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('applications')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'applications'
                  ? 'bg-white text-[#1A1A1A] shadow-sm'
                  : 'text-slate-600 hover:text-[#1A1A1A]'
              }`}
            >
              Applications
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('roster')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'roster'
                  ? 'bg-white text-[#1A1A1A] shadow-sm'
                  : 'text-slate-600 hover:text-[#1A1A1A]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Agent Roster
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              void (activeTab === 'applications' ? loadApplications() : loadRoster())
            }
            disabled={activeTab === 'applications' ? loading : rosterLoading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold border border-slate-300 rounded-lg text-[#1A1A1A] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 ${
                (activeTab === 'applications' ? loading : rosterLoading) ? 'animate-spin' : ''
              }`}
            />
            {activeTab === 'applications' ? 'Refresh' : 'Sync Roster'}
          </button>

          <button
            type="button"
            onClick={onNewApplication}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            New Onboarding
          </button>
        </div>
      </div>

      {activeTab === 'applications' ? (
        <>
          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-5 pr-6">
              <div className="text-xs font-medium text-slate-500">Total Records</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#1A1A1A] mt-1">
                {metrics.total}
              </div>
            </div>
            <div className="py-5 lg:px-6">
              <div className="text-xs font-medium text-slate-500">Saved Drafts</div>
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
              <div className="text-xs font-medium text-slate-500">Live MTN Gateway</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#1A1A1A] mt-1">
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
                      ? 'bg-white text-[#1A1A1A] shadow-sm'
                      : 'text-slate-600 hover:text-[#1A1A1A]'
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
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-[#1A1A1A] bg-white"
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
            <div className="border border-slate-200 rounded-lg overflow-hidden">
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
            <div className="border border-slate-200 rounded-lg py-16 px-6 text-center">
              <h2 className="text-lg font-bold text-[#1A1A1A] mb-1">
                {applications.length === 0
                  ? 'No onboarding applications yet'
                  : 'No matching records'}
              </h2>
              <p className="text-sm text-slate-500 mb-6">
                {applications.length === 0
                  ? 'Start a new MTN Business Prepaid registration or save a draft to track it here.'
                  : 'Try adjusting your status filter or search query.'}
              </p>
              {applications.length === 0 && (
                <button
                  type="button"
                  onClick={onNewApplication}
                  className="px-6 py-2.5 text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-full cursor-pointer"
                >
                  Start First Onboarding
                </button>
              )}
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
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
                        : app.agentType === 'external'
                          ? `Agent ${app.agentNumber || '—'}`
                          : 'Not selected';

                    return (
                      <tr key={app.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#1A1A1A]">
                            {app.businessName || applicantName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {app.businessName ? applicantName : app.roleType || 'Role pending'} ·{' '}
                            {app.simType === 'business'
                              ? 'Business SIM'
                              : app.simType === 'personal'
                                ? 'Personal SIM'
                                : 'SIM pending'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-[#1A1A1A] tabular-nums">
                            {agentId}
                          </div>
                          <div className="text-xs text-slate-500">
                            Dealer {app.internalDealerCode || app.externalDealerCode || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-[#1A1A1A] tabular-nums">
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
                          {formatTimestamp(app.updatedAt)}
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
          {/* CEREBUS AGENT ROSTER TAB */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-5 pr-6">
              <div className="text-xs font-medium text-slate-500">Synced Agents</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#1A1A1A] mt-1">
                {rosterMetrics.total}
              </div>
            </div>
            <div className="py-5 lg:px-6">
              <div className="text-xs font-medium text-slate-500">Compliant</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {rosterMetrics.compliant}
              </div>
            </div>
            <div className="py-5 pr-6 lg:px-6">
              <div className="text-xs font-medium text-slate-500">Attention Needed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {rosterMetrics.flagged}
              </div>
            </div>
            <div className="py-5 lg:pl-6">
              <div className="text-xs font-medium text-slate-500">Ledger Source</div>
              <div className="flex items-center justify-between gap-2 mt-2">
                <div className="text-sm font-mono text-[#1A1A1A] truncate">
                  {rosterConfigured
                    ? `${rosterProjectId} · ${rosterCollection}`
                    : 'Not configured'}
                </div>
                {rosterConfigured && (
                  <button
                    type="button"
                    onClick={() => setShowConfigEditor((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#1A1A1A] shrink-0 cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    {showConfigEditor ? 'Hide' : 'Configure'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="py-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: `All (${rosterMetrics.total})` },
                  { id: 'compliant', label: `Compliant (${rosterMetrics.compliant})` },
                  { id: 'attention', label: `Flagged (${rosterMetrics.flagged})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRosterFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rosterFilter === tab.id
                      ? 'bg-white text-[#1A1A1A] shadow-sm'
                      : 'text-slate-600 hover:text-[#1A1A1A]'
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
                placeholder="Search agent code, name, email…"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-[#1A1A1A] bg-white"
              />
            </div>
          </div>

          {rosterLoading ? (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              {[1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="h-11 px-4 border-b last:border-b-0 border-slate-100 flex items-center gap-4"
                >
                  <div className="h-3.5 w-28 bg-slate-100 rounded" />
                  <div className="h-3.5 w-44 bg-slate-100 rounded" />
                  <div className="h-3.5 w-24 bg-slate-100 rounded ml-auto" />
                </div>
              ))}
            </div>
          ) : rosterConfigured === false || showConfigEditor ? (
            <div className="border border-slate-200 rounded-xl p-6 sm:p-8 max-w-2xl space-y-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Database className="w-5 h-5 text-[#1A1A1A] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-lg font-bold text-[#1A1A1A]">
                      Connect Cerebus Payment &amp; Compliance Ledger
                    </h2>
                    <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                      Enter your environment variables in AI Studio Settings → Secrets to continue,
                      or enter your Cerebus Firebase project details below.
                    </p>
                  </div>
                </div>
                {showConfigEditor && rosterConfigured && (
                  <button
                    type="button"
                    onClick={() => setShowConfigEditor(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-[#1A1A1A] cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {/* Option 1: Copyable Environment Variables */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Option 1 · Environment Variables (Settings → Secrets)
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 font-mono text-xs text-slate-700">
                  {[
                    { key: 'CEREBUS_FIREBASE_PROJECT_ID', sample: 'CEREBUS_FIREBASE_PROJECT_ID' },
                    {
                      key: 'CEREBUS_FIREBASE_DATABASE_ID',
                      sample: 'CEREBUS_FIREBASE_DATABASE_ID=(default)',
                    },
                    {
                      key: 'CEREBUS_AGENTS_COLLECTION',
                      sample: 'CEREBUS_AGENTS_COLLECTION=agents',
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <span className="truncate">{item.sample}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(item.key, item.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-semibold bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 shrink-0 cursor-pointer"
                      >
                        {copiedKey === item.key ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-700" />
                            Copied name
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy name
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-700">IAM Read-Only Role:</span>{' '}
                    <span className="font-mono text-slate-800">roles/datastore.viewer</span> →{' '}
                    <span className="font-mono break-all text-slate-700">
                      ais-sandbox@ais-europe-west2-1a11c7b96be24.iam.gserviceaccount.com
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        'iam-sa',
                        'ais-sandbox@ais-europe-west2-1a11c7b96be24.iam.gserviceaccount.com'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 self-start sm:self-center shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'iam-sa' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-700" />
                        Copied email
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy email
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Option 2: Direct project details entry */}
              <form
                onSubmit={(e) => void handleSaveCerebusConfig(e)}
                className="pt-5 border-t border-slate-200 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Option 2 · Or enter the Cerebus Project details here
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSnippetBox((v) => !v)}
                    className="text-xs font-semibold text-slate-600 hover:text-[#1A1A1A] underline cursor-pointer"
                  >
                    {showSnippetBox ? 'Hide config paste' : 'Paste Firebase config snippet'}
                  </button>
                </div>

                {showSnippetBox && (
                  <div>
                    <textarea
                      rows={3}
                      value={cfgSnippet}
                      onChange={(e) => handleExtractFromSnippet(e.target.value)}
                      placeholder='Paste firebaseConfig ({ projectId: "your-cerebus-id", ... }) to auto-fill Project ID'
                      className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg outline-none focus:border-[#1A1A1A] bg-white"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1 border border-slate-300 rounded-lg px-3 py-2 bg-white focus-within:border-[#1A1A1A]">
                    <label
                      htmlFor="cfg-project-id"
                      className="block text-[11px] font-semibold text-slate-500 mb-0.5"
                    >
                      Firebase Project ID
                    </label>
                    <input
                      id="cfg-project-id"
                      type="text"
                      required
                      value={cfgProjectId}
                      onChange={(e) => setCfgProjectId(e.target.value)}
                      placeholder="cerebus-ledger-id"
                      className="w-full text-sm font-mono outline-none text-[#1A1A1A]"
                    />
                  </div>
                  <div className="border border-slate-300 rounded-lg px-3 py-2 bg-white focus-within:border-[#1A1A1A]">
                    <label
                      htmlFor="cfg-database-id"
                      className="block text-[11px] font-semibold text-slate-500 mb-0.5"
                    >
                      Firestore Database ID
                    </label>
                    <input
                      id="cfg-database-id"
                      type="text"
                      value={cfgDatabaseId}
                      onChange={(e) => setCfgDatabaseId(e.target.value)}
                      placeholder="(default)"
                      className="w-full text-sm font-mono outline-none text-[#1A1A1A]"
                    />
                  </div>
                  <div className="border border-slate-300 rounded-lg px-3 py-2 bg-white focus-within:border-[#1A1A1A]">
                    <label
                      htmlFor="cfg-collection"
                      className="block text-[11px] font-semibold text-slate-500 mb-0.5"
                    >
                      Agents Collection
                    </label>
                    <input
                      id="cfg-collection"
                      type="text"
                      value={cfgCollection}
                      onChange={(e) => setCfgCollection(e.target.value)}
                      placeholder="agents"
                      className="w-full text-sm font-mono outline-none text-[#1A1A1A]"
                    />
                  </div>
                </div>

                {rosterConfigSource === 'env' && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Note: <span className="font-mono">CEREBUS_FIREBASE_PROJECT_ID</span> is
                    currently set in environment secrets and takes priority over saved dashboard
                    settings.
                  </p>
                )}

                {cfgError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {cfgError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={cfgSaving || !cfgProjectId.trim()}
                    className="px-5 py-2.5 text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] disabled:bg-slate-200 disabled:text-slate-400 text-[#1A1A1A] rounded-full cursor-pointer"
                  >
                    {cfgSaving ? 'Connecting…' : 'Save & Sync Roster'}
                  </button>
                  {rosterConfigSource === 'saved' && (
                    <button
                      type="button"
                      onClick={() => void handleClearCerebusConfig()}
                      disabled={cfgSaving}
                      className="px-4 py-2.5 text-xs font-semibold border border-slate-300 rounded-full text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Disconnect Saved Project
                    </button>
                  )}
                </div>
              </form>
            </div>
          ) : rosterPermissionDenied ? (
            <div className="border border-amber-200 bg-amber-50/70 rounded-xl p-6 max-w-2xl">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-800 mt-0.5 shrink-0" />
                <div className="space-y-2 text-sm text-amber-900">
                  <div className="font-bold">Firestore IAM permission needed on Cerebus project</div>
                  <p className="leading-relaxed">
                    {rosterError ||
                      'Access to the Cerebus Firestore database was denied.'}{' '}
                    If Cerebus is a user-owned Firebase project, grant{' '}
                    <span className="font-mono">roles/datastore.viewer</span> to{' '}
                    <span className="font-mono">
                      ais-sandbox@ais-europe-west2-1a11c7b96be24.iam.gserviceaccount.com
                    </span>
                    . (Note: Google-hosted Starter Tier projects do not allow external server-side
                    IAM access until upgraded to a standard billed project.)
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowConfigEditor(true)}
                    className="mt-1 px-4 py-1.5 text-xs font-bold bg-white border border-amber-300 text-amber-900 rounded-full hover:bg-amber-100/60 cursor-pointer"
                  >
                    Change Cerebus Project Details
                  </button>
                </div>
              </div>
            </div>
          ) : filteredRoster.length === 0 ? (
            <div className="border border-slate-200 rounded-lg py-16 px-6 text-center">
              <h2 className="text-lg font-bold text-[#1A1A1A] mb-1">
                {rosterAgents.length === 0
                  ? `No agents found in "${rosterCollection}"`
                  : 'No matching agents'}
              </h2>
              <p className="text-sm text-slate-500">
                {rosterError ||
                  (rosterAgents.length === 0
                    ? `Verify CEREBUS_AGENTS_COLLECTION (currently "${rosterCollection}", DB "${rosterDatabaseId}") matches your Firestore collection path.`
                    : 'Try adjusting your search or compliance filter.')}
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Agent Code</th>
                    <th className="py-3 px-4">Agent Name &amp; Email</th>
                    <th className="py-3 px-4">Compliance</th>
                    <th className="py-3 px-4">Payment / Ledger</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredRoster.map((agent) => {
                    const isBlocked = BLOCKED_STATES.has(agent.complianceStatus);
                    return (
                      <tr key={agent.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-[#1A1A1A] tabular-nums">
                          {agent.agentCode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#1A1A1A]">{agent.fullName}</div>
                          <div className="text-xs text-slate-500">{agent.email || 'No email'}</div>
                        </td>
                        <td className="py-3 px-4">
                          {isBlocked ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 capitalize whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              {agent.complianceStatus}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 capitalize whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              {agent.complianceStatus}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-[#1A1A1A] tabular-nums">
                            {agent.ledgerBalance}
                          </div>
                          <div className="text-xs text-slate-500 capitalize">
                            {agent.paymentStatus}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isBlocked}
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
        <div className="fixed inset-0 z-30 flex justify-end bg-black/30">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-slate-500">{selected.id}</div>
                <h2 className="text-lg font-extrabold text-[#1A1A1A]">
                  {selected.businessName ||
                    [selected.firstName, selected.surname].filter(Boolean).join(' ') ||
                    'Application Record'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close detail drawer"
                className="p-2 text-slate-500 hover:text-[#1A1A1A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-sm">
              <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Status</div>
                  <div className="font-semibold text-[#1A1A1A] capitalize mt-0.5">
                    {selected.status} · {selected.gatewayMode}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">MTN Reference</div>
                  <div className="font-mono text-[#1A1A1A] mt-0.5">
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
                    <span className="font-medium capitalize">{selected.agentType || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Agent ID:</span>{' '}
                    <span className="font-mono">
                      {selected.oracleNumber || selected.agentNumber || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Dealer Code:</span>{' '}
                    <span className="font-mono">
                      {selected.internalDealerCode || selected.externalDealerCode || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Session ID:</span>{' '}
                    <span className="font-mono text-xs">{selected.dailySessionId || '—'}</span>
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
                    <span className="font-medium capitalize">{selected.roleType || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Name:</span>{' '}
                    <span className="font-medium">
                      {[selected.firstName, selected.surname].filter(Boolean).join(' ') || '—'}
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
                    <span className="font-mono">{selected.phoneNumber || '—'}</span>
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
                    <span className="font-medium">{selected.businessName || '—'}</span>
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
                      {selected.employmentDocId ? ` (${selected.employmentDocId})` : ''}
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
                className="px-5 py-2.5 text-sm font-semibold border border-slate-300 rounded-full text-[#1A1A1A] hover:bg-slate-50 cursor-pointer"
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
