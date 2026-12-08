import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileEdit,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { resolveChangeRequest } from '../services/ledgerService';
import {
  ChangeRequestCategory,
  ChangeRequestRecord,
  ChangeRequestStatus,
  isPrimarySuperUserAccount,
  isSuperUser,
  UserAccount,
} from '../types';
import { formatTimestamp, toMillis } from '../utils/cycleUtils';

interface ChangeRequestsViewProps {
  requests: ChangeRequestRecord[];
  actor: UserAccount;
  onNewRequest: () => void;
  onViewAgent?: (agentId: string) => void;
  onToast: (message: string) => void;
}

const CATEGORY_LABELS: Record<ChangeRequestCategory, string> = {
  personal_info: 'Agent Personal Info',
  agent_removal: 'Agent Removal',
  user_role: 'User Role Assignment',
  user_removal: 'User Removal / Status',
  other: 'Other Request',
};

export function ChangeRequestsView({
  requests,
  actor,
  onNewRequest,
  onViewAgent,
  onToast,
}: ChangeRequestsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | ChangeRequestStatus>(
    'pending',
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [notesByReq, setNotesByReq] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const actorIsSuper =
    isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
      else if (r.status === 'rejected') rejected += 1;
    }
    return { pending, approved, rejected, total: requests.length };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...requests]
      .filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (!q) return true;
        const haystack = [
          r.targetName,
          r.targetCode,
          r.targetEmail,
          r.fieldSummary,
          r.requestedChanges,
          r.reason,
          r.requestedByName,
          r.requestedByEmail,
          r.cerebusTeamLeader,
          CATEGORY_LABELS[r.category],
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [requests, statusFilter, searchTerm]);

  const handleResolve = async (
    req: ChangeRequestRecord,
    decision: 'approved' | 'rejected',
  ) => {
    if (!actorIsSuper || busyReqId) return;
    setError('');
    const note = (notesByReq[req.requestId] || '').trim();
    if (decision === 'rejected' && !note) {
      setError('Please enter a resolution note explaining why the request is rejected.');
      return;
    }
    setBusyReqId(req.requestId);
    try {
      await resolveChangeRequest(req, decision, note, actor);
      onToast(
        decision === 'approved'
          ? `Approved and completed change request for ${req.targetName}.`
          : `Rejected change request for ${req.targetName}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to resolve change request.',
      );
    } finally {
      setBusyReqId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FileEdit className="w-4 h-4 text-[#0812B8]" />
            <h2 className="text-sm font-semibold text-slate-900">
              Admin Change Requests Queue
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {actorIsSuper
              ? 'Super User queue: review requests submitted by Admins for agent personal info edits, role assignments, or user/agent removals.'
              : 'Admins cannot directly edit agent personal info, assign roles, or remove users/agents. Submit requests here for a Super User to action.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onNewRequest}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Change Request</span>
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              ['pending', `Pending (${counts.pending})`],
              ['approved', `Approved (${counts.approved})`],
              ['rejected', `Rejected (${counts.rejected})`],
              ['all', `All (${counts.total})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === key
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
            placeholder="Search agent, user, field, or requester..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {filteredRequests.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">
            No {statusFilter === 'all' ? '' : statusFilter} change requests
          </p>
          <p className="text-xs text-slate-500">
            {statusFilter === 'pending'
              ? 'All submitted change requests have been reviewed, or submit a new request using the button above.'
              : 'Switch status tabs or clear your search filter to view other requests.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((req) => {
            const isBusy = busyReqId === req.requestId;
            return (
              <div
                key={req.requestId}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-100 text-slate-700 border-slate-200">
                        {CATEGORY_LABELS[req.category]}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-700">
                        {req.targetCode}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {req.targetName}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {req.targetEmail ? `${req.targetEmail} · ` : ''}
                      Scope: {req.cerebusTeamLeader} · Requested by{' '}
                      <span className="font-medium text-slate-700">
                        {req.requestedByName}
                      </span>{' '}
                      ({formatTimestamp(req.createdAt)})
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {req.targetType === 'agent' &&
                      req.targetId &&
                      req.targetId !== 'system_access' &&
                      onViewAgent && (
                        <button
                          type="button"
                          onClick={() => onViewAgent(req.targetId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open Dossier</span>
                        </button>
                      )}
                    {req.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                        <Clock className="w-3.5 h-3.5" />
                        Pending Super User
                      </span>
                    ) : req.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-red-50 text-red-800 border border-red-200">
                        <XCircle className="w-3.5 h-3.5" />
                        Rejected
                      </span>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-700">
                      Fields / Action:{' '}
                    </span>
                    <span className="text-slate-900">{req.fieldSummary}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">
                      Requested Details:{' '}
                    </span>
                    <span className="text-slate-900 whitespace-pre-wrap">
                      {req.requestedChanges}
                    </span>
                  </div>
                  {req.reason && (
                    <div>
                      <span className="font-semibold text-slate-700">
                        Reason:{' '}
                      </span>
                      <span className="text-slate-700">{req.reason}</span>
                    </div>
                  )}
                </div>

                {req.status === 'pending' ? (
                  actorIsSuper ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                      <input
                        type="text"
                        value={notesByReq[req.requestId] || ''}
                        onChange={(e) =>
                          setNotesByReq((prev) => ({
                            ...prev,
                            [req.requestId]: e.target.value,
                          }))
                        }
                        placeholder="Resolution note (required if rejecting)..."
                        className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolve(req, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolve(req, 'approved')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          <span>Approve &amp; Mark Done</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-800">
                      Waiting for a Super User to review and apply this request.
                    </p>
                  )
                ) : (
                  <div className="text-xs text-slate-600 border-t border-slate-100 pt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {req.status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                      <strong className="text-slate-900">
                        {req.resolvedByName || 'Super User'}
                      </strong>
                      {req.resolvedAt
                        ? ` · ${req.resolvedAt.replace('T', ' ').replace('Z', '')}`
                        : ''}
                    </span>
                    {req.resolutionNotes && (
                      <span className="text-slate-700">
                        Note: {req.resolutionNotes}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
