import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { removeAllAgents } from '../services/ledgerService';
import {
  AgentRecord,
  GEOGRAPHIC_AREAS,
  isPrimarySuperUserAccount,
  isSuperUser,
  MonthlyConfirmation,
  OFFICIAL_TEAM_LEADERS,
  UserAccount,
  VerificationStatus,
} from '../types';
import {
  formatTimestamp,
  getAgentFullName,
  maskAccountNumber,
  toMillis,
} from '../utils/cycleUtils';
import { downloadCsv } from '../utils/csvUtils';
import {
  DocumentConfirmationFlag,
  VerificationStatusLabel,
} from './StatusLabel';
import { ExpandedPhotoTarget } from './PhotoLightboxModal';

interface AgentsDirectoryViewProps {
  agents: AgentRecord[];
  confirmations: MonthlyConfirmation[];
  activeCycle: string;
  actor: UserAccount;
  onOpenSignupLink?: () => void;
  onViewAgent: (agent: AgentRecord) => void;
  onExpandPhoto: (photo: ExpandedPhotoTarget) => void;
  onConfirmBanking: (
    agent: AgentRecord,
    cycleMonth: string,
    existingConf?: MonthlyConfirmation | null,
  ) => void;
  onToast?: (message: string) => void;
}

export function AgentsDirectoryView({
  agents,
  confirmations,
  activeCycle,
  actor,
  onOpenSignupLink,
  onViewAgent,
  onExpandPhoto,
  onConfirmBanking,
  onToast,
}: AgentsDirectoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [areaFilter, setAreaFilter] = useState('all');
  const [leaderFilter, setLeaderFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus>(
    'all',
  );
  const [docStatusFilter, setDocStatusFilter] = useState<
    'all' | 'needs_admin' | 'admin_confirmed' | 'super_confirmed'
  >('all');
  const [revealAccounts, setRevealAccounts] = useState(false);
  const [removeAllOpen, setRemoveAllOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [removingAll, setRemovingAll] = useState(false);
  const [removeAllError, setRemoveAllError] = useState('');

  const actorCanManageBulkRemove =
    isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);

  const cycleConfMap = useMemo(() => {
    const map = new Map<string, MonthlyConfirmation>();
    for (const c of confirmations) {
      if (c.cycleMonth === activeCycle) {
        map.set(c.agentId, c);
      }
    }
    return map;
  }, [confirmations, activeCycle]);

  const areas = useMemo(
    () =>
      Array.from(
        new Set([
          ...GEOGRAPHIC_AREAS,
          ...agents.map((a) => a.geographicArea).filter(Boolean),
        ]),
      ),
    [agents],
  );
  const leaders = useMemo(
    () =>
      Array.from(
        new Set([
          ...OFFICIAL_TEAM_LEADERS,
          ...agents.map((a) => a.cerebusTeamLeader).filter(Boolean),
        ]),
      ).sort(),
    [agents],
  );

  const filteredAgents = useMemo(() => {
    const tokens = searchTerm
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return agents
      .filter((agent) => {
        if (areaFilter !== 'all' && agent.geographicArea !== areaFilter)
          return false;
        if (leaderFilter !== 'all' && agent.cerebusTeamLeader !== leaderFilter)
          return false;

        const conf = cycleConfMap.get(agent.agentId);
        const effectiveStatus: VerificationStatus =
          conf?.verificationStatus || 'pending';
        if (statusFilter !== 'all') {
          if (statusFilter === 'confirmed') {
            if (
              effectiveStatus !== 'confirmed' &&
              effectiveStatus !== 'late_flagged'
            ) {
              return false;
            }
          } else if (effectiveStatus !== statusFilter) {
            return false;
          }
        }

        if (docStatusFilter !== 'all') {
          const isAdminDone = Boolean(agent.docsAdminConfirmed);
          const isSuperDone = Boolean(agent.docsSuperConfirmed);
          if (docStatusFilter === 'needs_admin' && isAdminDone) return false;
          if (
            docStatusFilter === 'admin_confirmed' &&
            (!isAdminDone || isSuperDone)
          ) {
            return false;
          }
          if (docStatusFilter === 'super_confirmed' && !isSuperDone) {
            return false;
          }
        }

        if (tokens.length === 0) return true;
        const haystack = [
          agent.cerebusAgentCode,
          getAgentFullName(agent),
          agent.informalName,
          `${agent.firstName || ''} ${agent.surname || ''}`.trim(),
          agent.emailAddress,
          agent.email,
          agent.cerebusTeamLeader,
          agent.geographicArea,
          agent.countryOfBirth || agent.nationality,
          agent.residentialAddress,
          agent.suburb,
          agent.townCity,
          agent.bankNameAndCode,
          agent.idPassportNumber,
          agent.cellphoneNumber,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        return tokens.every((token) => haystack.includes(token));
      })
      .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  }, [
    agents,
    searchTerm,
    areaFilter,
    leaderFilter,
    statusFilter,
    docStatusFilter,
    cycleConfMap,
  ]);

  const hasActiveFilters =
    searchTerm.trim().length > 0 ||
    areaFilter !== 'all' ||
    leaderFilter !== 'all' ||
    statusFilter !== 'all' ||
    docStatusFilter !== 'all';

  const handleClearFilters = () => {
    setSearchTerm('');
    setAreaFilter('all');
    setLeaderFilter('all');
    setStatusFilter('all');
    setDocStatusFilter('all');
  };

  const handleExportCsv = () => {
    if (filteredAgents.length === 0) return;

    const headers = [
      'Skhokho agent code',
      'Agent Status',
      'Full Name',
      'First name',
      'Middle names',
      'Surname',
      'Informal name',
      'Email',
      'Contact Email',
      'Cellphone number',
      'WhatsApp number',
      'Sales area',
      'Cerebus team leader',
      'MoMo agent',
      'Country of birth',
      'Country code',
      'ID document type',
      'ID document expire date',
      'ID document number',
      'Date of birth',
      'Gender',
      'Disabled',
      'Disability type',
      'Residential address',
      'Street number',
      'Street name',
      'Suburb',
      'Town/city',
      'Postal code',
      'Province',
      'Next of kin name',
      'Next of Kin contact number',
      'Next of Kin relationship',
      'T-shirt style',
      'T-shirt size',
      'Hat size',
      'Bank name and code',
      'Account holder name',
      'Account type',
      'Account number',
      'ID Document On File',
      'Bank Document',
      'Admin Docs Confirmed',
      'Admin Docs Confirmed By',
      'Super User Docs Confirmed',
      'Super User Docs Confirmed By',
      'Banking Status',
      'Confirmation Action',
      'Confirmed / Updated At',
      'Verified By',
      'Verified At',
      'Onboarded At',
      'Your comments',
    ];

    const rows = filteredAgents.map((a) => {
      const conf = cycleConfMap.get(a.agentId);
      const rawStatus = conf?.verificationStatus || 'pending';
      const displayStatus =
        rawStatus === 'late_flagged' ? 'confirmed' : rawStatus;
      return [
        a.cerebusAgentCode,
        a.status,
        getAgentFullName(a),
        a.firstName,
        a.middleNames,
        a.surname,
        a.informalName || '',
        (a.emailAddress || '').replace(/\s+/g, ''),
        (a.email || '').replace(/\s+/g, ''),
        (a.cellphoneNumber || '').replace(/\s+/g, ''),
        (a.whatsappNumber || '').replace(/\s+/g, ''),
        a.geographicArea,
        a.cerebusTeamLeader,
        a.momoAgent || 'No',
        a.countryOfBirth || a.nationality || '',
        a.countryCode || '',
        a.idDocumentType,
        a.passportExpiryDate || '',
        a.idPassportNumber,
        a.dateOfBirth || '',
        a.gender || '',
        a.isDisabled || 'No',
        a.disabilityType || '',
        a.residentialAddress || '',
        a.streetNumber || '',
        a.streetName || '',
        a.suburb || '',
        a.townCity || '',
        a.postalCode || '',
        a.province || '',
        a.nextOfKinName || '',
        (a.nextOfKinContactNumber || '').replace(/\s+/g, ''),
        a.nextOfKinRelationship || '',
        a.tShirtStyle,
        a.tShirtSize,
        a.hatSize || '',
        conf?.bankNameAndCode || a.bankNameAndCode,
        conf?.accountHolderName || a.accountHolderName,
        conf?.accountType || a.accountType,
        conf?.accountNumber || a.accountNumber,
        a.idDocName || (a.idDocId ? 'Yes' : 'No'),
        conf?.bankDocName || '',
        a.docsAdminConfirmed ? 'Confirmed' : 'Not Confirmed',
        a.docsAdminConfirmedByName || '',
        a.docsSuperConfirmed ? 'Confirmed' : 'Not Confirmed',
        a.docsSuperConfirmedByName || '',
        displayStatus,
        conf?.actionKind || '',
        conf ? formatTimestamp(conf.updatedAt || conf.submittedAt) : '',
        conf?.verifiedByName || '',
        conf?.verifiedAt || '',
        formatTimestamp(a.timestamp),
        a.yourComments,
      ];
    });

    const filterSuffix = hasActiveFilters ? '_filtered' : '';
    downloadCsv(
      `cerebus_agents_records${filterSuffix}.csv`,
      headers,
      rows,
    );
    onToast?.(
      `Exported ${filteredAgents.length} filtered agent record(s) to CSV.`,
    );
  };

  const handleConfirmRemoveAll = async () => {
    if (!actorCanManageBulkRemove || removingAll) return;
    if (confirmPhrase.trim().toUpperCase() !== 'REMOVE ALL') {
      setRemoveAllError('Type REMOVE ALL to confirm deleting all agent records.');
      return;
    }
    setRemoveAllError('');
    setRemovingAll(true);
    try {
      const res = await removeAllAgents(actor);
      setRemoveAllOpen(false);
      setConfirmPhrase('');
      onToast?.(
        `Removed ${res.removedAgents} agent(s), ${res.removedConfirmations} banking record(s), ${res.removedDocs} document(s), and ${res.removedUsers} agent profile(s).`,
      );
    } catch (err) {
      setRemoveAllError(
        err instanceof Error ? err.message : 'Unable to remove all agents.',
      );
    } finally {
      setRemovingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500 px-1">
          <span className="font-mono tabular-nums font-semibold text-slate-800">
            {filteredAgents.length}
          </span>{' '}
          {hasActiveFilters ? (
            <>
              of{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {agents.length}
              </span>{' '}
              matching agents
            </>
          ) : (
            <>agent{agents.length === 1 ? '' : 's'} in directory</>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
          <button
            type="button"
            onClick={() => setRevealAccounts((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {revealAccounts ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            <span>{revealAccounts ? 'Mask Accounts' : 'Reveal Accounts'}</span>
          </button>

          <button
            type="button"
            disabled={filteredAgents.length === 0}
            onClick={handleExportCsv}
            title={`Export ${filteredAgents.length} filtered agent record(s) to CSV`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export to CSV ({filteredAgents.length})</span>
          </button>

          {actorCanManageBulkRemove && agents.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setConfirmPhrase('');
                setRemoveAllError('');
                setRemoveAllOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove All Agents</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Container */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            role="searchbox"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, email, or team leader..."
            aria-label="Search agents by name, email, or assigned team leader"
            className="w-full pl-9 pr-8 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear search query"
              title="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value)}
          aria-label="Filter by sales area"
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="all">All Sales Areas</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          value={leaderFilter}
          onChange={(e) => setLeaderFilter(e.target.value)}
          aria-label="Filter by team leader"
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="all">All Team Leaders</option>
          {leaders.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | VerificationStatus)
          }
          aria-label="Filter by banking status"
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="all">All Banking States</option>
          <option value="pending">Pending Confirmation</option>
          <option value="confirmed">Agent Confirmed</option>
          <option value="admin_verified">Admin Confirmed</option>
          <option value="verified">Super User Confirmed</option>
          <option value="rejected">Correction Needed</option>
        </select>

        <select
          value={docStatusFilter}
          onChange={(e) =>
            setDocStatusFilter(
              e.target.value as
                | 'all'
                | 'needs_admin'
                | 'admin_confirmed'
                | 'super_confirmed',
            )
          }
          aria-label="Filter by document confirmation flag"
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="all">All Document Flags</option>
          <option value="needs_admin">Docs: Not Confirmed</option>
          <option value="admin_confirmed">Docs: Admin Confirmed</option>
          <option value="super_confirmed">Docs: Super User Confirmed</option>
        </select>
      </div>

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
          <span>
            Showing{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-800">
              {filteredAgents.length}
            </span>{' '}
            of{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-800">
              {agents.length}
            </span>{' '}
            agents
          </span>
          <button
            type="button"
            onClick={handleClearFilters}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0812B8] hover:underline cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Clear filters
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredAgents.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              No agents match your current filters
            </p>
            <p className="text-xs text-slate-500">
              Share an onboarding signup link or clear your search filters.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear Filters
                </button>
              )}
              {onOpenSignupLink && (
                <button
                  type="button"
                  onClick={onOpenSignupLink}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Share Signup Link
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Agent Code
                  </th>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Agent Name & Contact
                  </th>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Area & Team Leader
                  </th>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Banking Details
                  </th>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Compliance Docs
                  </th>
                  <th className="px-4 py-3 text-left font-medium whitespace-nowrap">
                    Banking Status
                  </th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredAgents.map((agent) => {
                  const conf = cycleConfMap.get(agent.agentId);
                  const fullName = getAgentFullName(agent);
                  const hasBankProof = Boolean(
                    conf?.bankDocId ||
                      conf?.actionKind === 'confirmed_existing',
                  );
                  const hasId = Boolean(agent.idDocId);

                  return (
                    <tr
                      key={agent.agentId}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-semibold text-slate-900">
                          {agent.cerebusAgentCode}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-400">
                          {formatTimestamp(agent.timestamp)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              if (agent.photoThumbUrl || agent.photoDocId) {
                                onExpandPhoto({
                                  title: fullName,
                                  subtitle: `${agent.cerebusAgentCode} · ${agent.geographicArea}`,
                                  docId: agent.photoDocId,
                                  fallbackThumbUrl: agent.photoThumbUrl,
                                  fileName: agent.photoDocName,
                                });
                              } else {
                                onViewAgent(agent);
                              }
                            }}
                            className="shrink-0 rounded-full overflow-hidden border border-slate-200 bg-slate-100 cursor-pointer hover:ring-2 hover:ring-[#0812B8] transition-all"
                            title={
                              agent.photoThumbUrl || agent.photoDocId
                                ? `Click to expand ${fullName}'s profile picture`
                                : `View ${fullName}`
                            }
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
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onViewAgent(agent)}
                              className="text-left font-medium text-slate-900 hover:text-blue-700 cursor-pointer block truncate"
                            >
                              {fullName}
                            </button>
                            <div className="text-xs text-slate-500 truncate max-w-[200px]">
                              {agent.emailAddress}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-900 text-xs font-medium">
                          {agent.geographicArea}
                        </div>
                        <div className="text-xs text-slate-500">
                          {agent.cerebusTeamLeader}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-medium text-slate-900">
                          {agent.bankNameAndCode}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500">
                          {agent.accountType} ·{' '}
                          {revealAccounts
                            ? agent.accountNumber
                            : maskAccountNumber(agent.accountNumber)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap space-y-1">
                        <div>
                          <span className={hasId ? 'text-emerald-700' : 'text-red-700'}>
                            ID {hasId ? '✓' : '×'}
                          </span>
                          <span aria-hidden="true" className="mx-1.5 text-slate-300">
                            /
                          </span>
                          <span
                            className={
                              hasBankProof ? 'text-emerald-700' : 'text-amber-700'
                            }
                          >
                            Bank Proof {hasBankProof ? '✓' : '—'}
                          </span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <DocumentConfirmationFlag
                            confirmed={Boolean(agent.docsAdminConfirmed)}
                            roleLabel="Admin"
                            variant="admin"
                            compact
                          />
                          <DocumentConfirmationFlag
                            confirmed={Boolean(agent.docsSuperConfirmed)}
                            roleLabel="Super"
                            variant="super"
                            compact
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <VerificationStatusLabel
                          status={conf?.verificationStatus || 'pending'}
                          isLateAfterCutoff={conf?.isLateAfterCutoff}
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onViewAgent(agent)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onConfirmBanking(agent, activeCycle, conf)
                            }
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 hover:bg-blue-100/70 rounded-md transition-colors cursor-pointer"
                          >
                            Bank
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {removeAllOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900">
                  Remove All Agents
                </h3>
              </div>
              <button
                type="button"
                disabled={removingAll}
                onClick={() => setRemoveAllOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                This will permanently remove all{' '}
                <span className="font-semibold text-slate-900">
                  {agents.length}
                </span>{' '}
                agent record{agents.length === 1 ? '' : 's'}, their banking
                confirmations, uploaded documents, bank registry entries, agent
                audit logs, and agent user profiles. Super User, Admin, and Team
                Leader accounts are kept.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Type <span className="font-mono font-semibold">REMOVE ALL</span> to confirm
                </label>
                <input
                  type="text"
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="REMOVE ALL"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-600 font-mono"
                />
              </div>
              {removeAllError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {removeAllError}
                </div>
              )}
              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={removingAll}
                  onClick={() => setRemoveAllOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    removingAll ||
                    confirmPhrase.trim().toUpperCase() !== 'REMOVE ALL'
                  }
                  onClick={() => void handleConfirmRemoveAll()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {removingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {removingAll ? 'Removing...' : 'Permanently Remove All'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
