import React, { useMemo, useState } from 'react';
import { FileEdit, Loader2, Send, X } from 'lucide-react';
import { createChangeRequest } from '../services/ledgerService';
import {
  AgentRecord,
  ChangeRequestCategory,
  UserAccount,
} from '../types';
import { getAgentFullName } from '../utils/cycleUtils';

interface ChangeRequestModalProps {
  actor: UserAccount;
  agents: AgentRecord[];
  users?: UserAccount[];
  initialCategory?: ChangeRequestCategory;
  initialAgent?: AgentRecord | null;
  initialUser?: UserAccount | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const CATEGORY_OPTIONS: {
  value: ChangeRequestCategory;
  label: string;
  hint: string;
}[] = [
  {
    value: 'personal_info',
    label: 'Edit Agent Personal Info',
    hint: 'Update name, ID/passport, cellphone, residential address, uniform size, or team assignment.',
  },
  {
    value: 'agent_removal',
    label: 'Remove / Deactivate Agent',
    hint: 'Request removal or status deactivation of an agent dossier.',
  },
  {
    value: 'user_role',
    label: 'Assign / Change User Role',
    hint: 'Request granting or updating Admin, Team Leader (with team scope), or Agent access.',
  },
  {
    value: 'user_removal',
    label: 'Remove / Disable / Archive User',
    hint: 'Request disabling, archiving, or deleting a platform user account.',
  },
  {
    value: 'other',
    label: 'Other Super User Action',
    hint: 'Request any other restricted Super User change.',
  },
];

export function ChangeRequestModal({
  actor,
  agents,
  users = [],
  initialCategory = 'personal_info',
  initialAgent = null,
  initialUser = null,
  onClose,
  onSuccess,
}: ChangeRequestModalProps) {
  const [category, setCategory] = useState<ChangeRequestCategory>(initialCategory);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    initialAgent?.agentId || agents[0]?.agentId || '',
  );
  const [selectedUserId, setSelectedUserId] = useState<string>(
    initialUser?.uid || users[0]?.uid || '',
  );
  const [manualTargetName, setManualTargetName] = useState<string>(
    initialUser?.displayName || '',
  );
  const [manualTargetEmail, setManualTargetEmail] = useState<string>(
    initialUser?.email || '',
  );
  const [fieldSummary, setFieldSummary] = useState<string>(() => {
    if (initialCategory === 'agent_removal') return 'Remove Agent Record';
    if (initialCategory === 'user_role') return 'Assign / Update Role';
    if (initialCategory === 'user_removal') return 'Disable / Remove User Account';
    return '';
  });
  const [requestedChanges, setRequestedChanges] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isAgentTargetCategory =
    category === 'personal_info' || category === 'agent_removal';
  const isUserTargetCategory =
    category === 'user_role' || category === 'user_removal';

  const sortedAgents = useMemo(
    () =>
      [...agents].sort((a, b) =>
        (a.cerebusAgentCode || '').localeCompare(b.cerebusAgentCode || ''),
      ),
    [agents],
  );

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) =>
        (a.displayName || a.email || '').localeCompare(
          b.displayName || b.email || '',
        ),
      ),
    [users],
  );

  const activeAgent = useMemo(
    () =>
      initialAgent && initialAgent.agentId === selectedAgentId
        ? initialAgent
        : sortedAgents.find((a) => a.agentId === selectedAgentId) || null,
    [initialAgent, sortedAgents, selectedAgentId],
  );

  const activeUser = useMemo(
    () =>
      initialUser && initialUser.uid === selectedUserId
        ? initialUser
        : sortedUsers.find((u) => u.uid === selectedUserId) || null,
    [initialUser, sortedUsers, selectedUserId],
  );

  const handleCategoryChange = (nextCategory: ChangeRequestCategory) => {
    setCategory(nextCategory);
    if (nextCategory === 'agent_removal' && !fieldSummary.trim()) {
      setFieldSummary('Remove Agent Record');
    } else if (nextCategory === 'user_role' && !fieldSummary.trim()) {
      setFieldSummary('Assign / Update Role');
    } else if (nextCategory === 'user_removal' && !fieldSummary.trim()) {
      setFieldSummary('Disable / Remove User Account');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fieldSummary.trim()) {
      setError('Please enter which field(s), role, or action should be updated.');
      return;
    }
    if (!requestedChanges.trim()) {
      setError('Please describe the exact new values or changes requested.');
      return;
    }

    let targetType: 'agent' | 'user' = 'agent';
    let targetId = 'system_access';
    let targetCode = 'ACCESS';
    let targetName = '';
    let targetEmail = '';
    let cerebusTeamLeader = 'Operations';

    if (isAgentTargetCategory) {
      if (!activeAgent) {
        setError('Please select an agent.');
        return;
      }
      targetType = 'agent';
      targetId = activeAgent.agentId;
      targetCode = activeAgent.cerebusAgentCode || 'AGENT';
      targetName = getAgentFullName(activeAgent) || activeAgent.emailAddress;
      targetEmail = activeAgent.emailAddress || activeAgent.email || '';
      cerebusTeamLeader = activeAgent.cerebusTeamLeader || 'Operations';
    } else if (isUserTargetCategory) {
      targetType = 'user';
      if (activeUser) {
        targetId = activeUser.uid;
        targetCode = 'ACCESS';
        targetName = activeUser.displayName || activeUser.email;
        targetEmail = activeUser.email;
        cerebusTeamLeader = activeUser.teamLeaderName || 'Operations';
      } else {
        if (!manualTargetName.trim()) {
          setError('Please select or enter the user name.');
          return;
        }
        targetId = 'user_request';
        targetCode = 'ACCESS';
        targetName = manualTargetName.trim();
        targetEmail = manualTargetEmail.trim();
      }
    } else {
      if (activeAgent && selectedAgentId) {
        targetType = 'agent';
        targetId = activeAgent.agentId;
        targetCode = activeAgent.cerebusAgentCode || 'AGENT';
        targetName = getAgentFullName(activeAgent) || activeAgent.emailAddress;
        targetEmail = activeAgent.emailAddress || '';
        cerebusTeamLeader = activeAgent.cerebusTeamLeader || 'Operations';
      } else {
        targetType = 'user';
        targetId = 'system_access';
        targetCode = 'OPS';
        targetName = manualTargetName.trim() || 'Operations Change Request';
        targetEmail = manualTargetEmail.trim() || actor.email;
      }
    }

    setSubmitting(true);
    try {
      await createChangeRequest(
        {
          category,
          targetType,
          targetId,
          targetCode,
          targetName,
          targetEmail,
          cerebusTeamLeader,
          fieldSummary: fieldSummary.trim(),
          requestedChanges: requestedChanges.trim(),
          reason: reason.trim(),
        },
        actor,
      );
      onSuccess(
        `Submitted change request for ${targetName} to Super Users for review.`,
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit change request.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedHint =
    CATEGORY_OPTIONS.find((opt) => opt.value === category)?.hint || '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0812B8]/10 text-[#0812B8] flex items-center justify-center shrink-0">
              <FileEdit className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Request Change (Super User Action)
              </h2>
              <p className="text-xs text-slate-500">
                Submit a structured request for a Super User to review and apply.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Request Type <span className="text-red-600">*</span>
            </label>
            <select
              value={category}
              disabled={submitting}
              onChange={(e) =>
                handleCategoryChange(e.target.value as ChangeRequestCategory)
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {selectedHint && (
              <p className="text-[11px] text-slate-500 mt-1">{selectedHint}</p>
            )}
          </div>

          {isAgentTargetCategory && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Agent <span className="text-red-600">*</span>
              </label>
              {initialAgent ? (
                <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {initialAgent.cerebusAgentCode} · {getAgentFullName(initialAgent)}
                  </span>
                  <span className="text-slate-500">
                    TL: {initialAgent.cerebusTeamLeader}
                  </span>
                </div>
              ) : (
                <select
                  value={selectedAgentId}
                  disabled={submitting}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">Select agent...</option>
                  {sortedAgents.map((a) => (
                    <option key={a.agentId} value={a.agentId}>
                      {a.cerebusAgentCode} — {getAgentFullName(a)} ({a.cerebusTeamLeader})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {isUserTargetCategory && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target User <span className="text-red-600">*</span>
              </label>
              {initialUser ? (
                <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {initialUser.displayName || initialUser.email}
                  </span>
                  <span className="text-slate-500 font-mono">
                    {initialUser.role.replace('_', ' ')} · {initialUser.email}
                  </span>
                </div>
              ) : sortedUsers.length > 0 ? (
                <select
                  value={selectedUserId}
                  disabled={submitting}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">Select platform user...</option>
                  {sortedUsers.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName || u.email} ({u.role.replace('_', ' ')}) — {u.email}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={manualTargetName}
                    onChange={(e) => setManualTargetName(e.target.value)}
                    placeholder="User full name"
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    value={manualTargetEmail}
                    onChange={(e) => setManualTargetEmail(e.target.value)}
                    placeholder="User email / login"
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
            </div>
          )}

          {category === 'other' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Name / Subject
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={manualTargetName}
                  onChange={(e) => setManualTargetName(e.target.value)}
                  placeholder="Agent code, user, or subject"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Email (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={manualTargetEmail}
                  onChange={(e) => setManualTargetEmail(e.target.value)}
                  placeholder="Email if applicable"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Field(s) or Action Requested <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={200}
              disabled={submitting}
              value={fieldSummary}
              onChange={(e) => setFieldSummary(e.target.value)}
              placeholder={
                category === 'personal_info'
                  ? 'e.g. Cellphone number & residential address'
                  : category === 'user_role'
                    ? 'e.g. Assign Team Leader (Innocent Chauke)'
                    : 'Summary of change requested'
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Requested New Values / Details <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              maxLength={1000}
              disabled={submitting}
              value={requestedChanges}
              onChange={(e) => setRequestedChanges(e.target.value)}
              placeholder="Specify the exact values to update or action to perform..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Reason / Supporting Context (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={500}
              disabled={submitting}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this change needed?"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
            />
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{submitting ? 'Submitting...' : 'Submit Request'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
