import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  FileEdit,
  FileText,
  History,
  KeyRound,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  confirmAgentDocumentsBySuperUser,
  removeSingleAgent,
  resetAgentDocumentsVerification,
  verifyAgentDocumentsByAdmin,
} from '../services/ledgerService';
import {
  AgentRecord,
  AuditLogEntry,
  ChangeRequestCategory,
  isAdminOrSuper,
  isPrimarySuperUserAccount,
  isSuperUser,
  MonthlyConfirmation,
  UserAccount,
} from '../types';
import {
  formatTimestamp,
  getAgentFullName,
  maskAccountNumber,
  toMillis,
} from '../utils/cycleUtils';
import {
  DocumentConfirmationFlag,
  VerificationStatusLabel,
} from './StatusLabel';
import { ExpandedPhotoTarget } from './PhotoLightboxModal';

interface AgentDossierDrawerProps {
  agent: AgentRecord;
  confirmations: MonthlyConfirmation[];
  auditLogs: AuditLogEntry[];
  activeCycle: string;
  actor: UserAccount;
  onClose: () => void;
  onEditPersonal: (agent: AgentRecord) => void;
  onRequestChange?: (
    agent: AgentRecord,
    category?: ChangeRequestCategory,
  ) => void;
  onConfirmBanking: (
    agent: AgentRecord,
    cycleMonth: string,
    existingConf?: MonthlyConfirmation | null,
  ) => void;
  onPreviewDoc: (docId: string, title: string) => void;
  onExpandPhoto: (photo: ExpandedPhotoTarget) => void;
  onViewSignupDetails?: (agent: AgentRecord) => void;
  onAgentDeleted?: () => void;
  onToast?: (message: string) => void;
}

type DossierTab = 'profile' | 'banking' | 'docs' | 'audit';

export function AgentDossierDrawer({
  agent,
  confirmations,
  auditLogs,
  activeCycle,
  actor,
  onClose,
  onEditPersonal,
  onRequestChange,
  onConfirmBanking,
  onPreviewDoc,
  onExpandPhoto,
  onViewSignupDetails,
  onAgentDeleted,
  onToast,
}: AgentDossierDrawerProps) {
  const [tab, setTab] = useState<DossierTab>('profile');
  const [revealAcct, setRevealAcct] = useState(false);
  const [docNotes, setDocNotes] = useState(agent.docsVerificationNotes || '');
  const [docBusy, setDocBusy] = useState(false);
  const [docError, setDocError] = useState('');
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingAgent, setRemovingAgent] = useState(false);
  const [removeError, setRemoveError] = useState('');

  useEffect(() => {
    setDocNotes(agent.docsVerificationNotes || '');
    setDocError('');
    setConfirmRemoveOpen(false);
    setRemoveError('');
  }, [agent.agentId, agent.docsVerificationNotes]);

  const fullName = getAgentFullName(agent);
  const agentConfirmations = confirmations
    .filter((c) => c.agentId === agent.agentId)
    .sort((a, b) => b.cycleMonth.localeCompare(a.cycleMonth));

  const agentLogs = auditLogs
    .filter((l) => l.agentId === agent.agentId)
    .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));

  const activeCycleConf =
    agentConfirmations.find((c) => c.cycleMonth === activeCycle) || null;

  const docsAdminConfirmed = Boolean(agent.docsAdminConfirmed);
  const docsSuperConfirmed = Boolean(agent.docsSuperConfirmed);
  const actorIsAdminOnly = actor.role === 'admin' && !isPrimarySuperUserAccount(actor);
  const actorIsSuper = isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);
  const actorCanDeleteAgent = actorIsSuper;
  const actorCanViewSignupDetails =
    actorIsSuper ||
    (actor.role === 'team_leader' &&
      Boolean(actor.teamLeaderName) &&
      actor.teamLeaderName === agent.cerebusTeamLeader);
  const hasAnyUploadedDoc = Boolean(
    agent.idDocId ||
      agent.contractDocId ||
      agent.photoDocId ||
      agent.latestBankDocId ||
      agentConfirmations.some((c) => Boolean(c.bankDocId)),
  );

  const handleAdminVerifyDocs = async () => {
    setDocError('');
    setDocBusy(true);
    try {
      await verifyAgentDocumentsByAdmin(agent, docNotes, actor);
      onToast?.(
        actorIsSuper
          ? `Verified and confirmed Admin compliance documents on behalf of Admin for ${agent.cerebusAgentCode}.`
          : `Admin verified and confirmed compliance documents for ${agent.cerebusAgentCode}.`,
      );
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : 'Unable to verify agent documents.',
      );
    } finally {
      setDocBusy(false);
    }
  };

  const handleSuperConfirmDocs = async () => {
    setDocError('');
    setDocBusy(true);
    try {
      await confirmAgentDocumentsBySuperUser(agent, docNotes, actor);
      onToast?.(
        `Super User confirmed compliance documents for ${agent.cerebusAgentCode}.`,
      );
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : 'Unable to confirm agent documents.',
      );
    } finally {
      setDocBusy(false);
    }
  };

  const handleResetDocsVerification = async () => {
    setDocError('');
    if (!docNotes.trim()) {
      setDocError(
        'Please enter a review note explaining why document confirmation is being reset.',
      );
      return;
    }
    setDocBusy(true);
    try {
      await resetAgentDocumentsVerification(agent, docNotes, actor);
      onToast?.(
        `Reset document confirmation flags for ${agent.cerebusAgentCode}.`,
      );
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : 'Unable to reset document confirmation.',
      );
    } finally {
      setDocBusy(false);
    }
  };

  const handleRemoveAgent = async () => {
    if (!actorCanDeleteAgent || removingAgent) return;
    setRemoveError('');
    setRemovingAgent(true);
    try {
      await removeSingleAgent(agent, actor);
      onToast?.(`Removed agent ${agent.cerebusAgentCode} (${fullName}).`);
      onAgentDeleted?.();
      onClose();
    } catch (err) {
      setRemoveError(
        err instanceof Error ? err.message : 'Unable to remove agent.',
      );
    } finally {
      setRemovingAgent(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-slate-900/40 flex justify-end">
      <div className="bg-white border-l border-slate-200 w-full max-w-2xl h-full flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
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
                title="Click to expand whole profile picture"
                className="group relative shrink-0 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 cursor-pointer hover:ring-2 hover:ring-[#0812B8] transition-all"
              >
                {agent.photoThumbUrl ? (
                  <img
                    src={agent.photoThumbUrl}
                    alt={fullName}
                    className="w-16 h-16 object-cover group-hover:opacity-90 transition-opacity"
                  />
                ) : (
                  <div className="w-16 h-16 flex items-center justify-center text-slate-500">
                    <User className="w-7 h-7" />
                  </div>
                )}
              </button>
            ) : (
              <div className="w-16 h-16 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                <User className="w-7 h-7" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                <span className="font-mono tabular-nums font-medium text-slate-700">
                  {agent.cerebusAgentCode}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{agent.geographicArea}</span>
                <span aria-hidden="true">·</span>
                <span>TL: {agent.cerebusTeamLeader}</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 mt-1 truncate">
                {fullName}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                Onboarded {formatTimestamp(agent.timestamp)} · Updated{' '}
                {formatTimestamp(agent.updatedAt)}
              </p>
              <div className="flex items-center gap-3 flex-wrap mt-2">
                <DocumentConfirmationFlag
                  confirmed={docsAdminConfirmed}
                  roleLabel="Admin Docs"
                  variant="admin"
                  compact
                />
                <DocumentConfirmationFlag
                  confirmed={docsSuperConfirmed}
                  roleLabel="Super User Docs"
                  variant="super"
                  compact
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent dossier"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'profile'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Profile
            </button>
            <button
              type="button"
              onClick={() => setTab('banking')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'banking'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              Banking & Cycles
            </button>
            <button
              type="button"
              onClick={() => setTab('docs')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'docs'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Documents
            </button>
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'audit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Logs ({agentLogs.length})
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {actorCanDeleteAgent && (
              <button
                type="button"
                onClick={() => {
                  setRemoveError('');
                  setConfirmRemoveOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
            {actorIsAdminOnly ? (
              onRequestChange && (
                <button
                  type="button"
                  onClick={() => onRequestChange(agent, 'personal_info')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileEdit className="w-3.5 h-3.5" />
                  Request Change
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => onEditPersonal(agent)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Info & Docs
              </button>
            )}
            {actorCanViewSignupDetails && onViewSignupDetails && (
              <button
                type="button"
                onClick={() => onViewSignupDetails(agent)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                View Login Credentials
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onConfirmBanking(agent, activeCycle, activeCycleConf)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Confirm Banking
            </button>
          </div>
        </div>

        {confirmRemoveOpen && actorCanDeleteAgent && (
          <div className="px-6 py-3 bg-red-50 border-b border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-red-900">
              <p className="font-semibold">
                Permanently remove {agent.cerebusAgentCode} ({fullName})?
              </p>
              <p className="text-red-700">
                Deletes this agent record, banking confirmations, documents, and portal login profile.
              </p>
              {removeError && (
                <p className="text-red-800 font-medium mt-1">{removeError}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={removingAgent}
                onClick={() => setConfirmRemoveOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingAgent}
                onClick={() => void handleRemoveAgent()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {removingAgent ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{removingAgent ? 'Removing...' : 'Confirm Remove'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'profile' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  01 · Cerebus Assignment
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-xs text-slate-500">Sales area</dt>
                    <dd className="text-slate-900">{agent.geographicArea}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Cerebus team leader</dt>
                    <dd className="text-slate-900">{agent.cerebusTeamLeader}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Skhokho agent code</dt>
                    <dd className="font-mono tabular-nums text-slate-900 font-medium">
                      {agent.cerebusAgentCode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">
                      Would you like to be a MoMo agent?
                    </dt>
                    <dd className="text-slate-900">{agent.momoAgent || 'No'}</dd>
                  </div>
                </dl>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  02 · Personal Identity &amp; Residential Address
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-xs text-slate-500">First name</dt>
                    <dd className="text-slate-900">{agent.firstName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Middle names</dt>
                    <dd className="text-slate-900">{agent.middleNames || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Surname</dt>
                    <dd className="text-slate-900">{agent.surname}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Informal name</dt>
                    <dd className="text-slate-900">{agent.informalName || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Country of birth</dt>
                    <dd className="text-slate-900">
                      {agent.countryOfBirth || agent.nationality || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Country code</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.countryCode || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">ID document type</dt>
                    <dd className="text-slate-900">{agent.idDocumentType}</dd>
                  </div>
                  {(agent.idDocumentType !== 'National ID' || agent.passportExpiryDate) && (
                    <div>
                      <dt className="text-xs text-slate-500">ID document expire date</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        {agent.passportExpiryDate || '—'}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-slate-500">ID document number</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.idPassportNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Date of birth</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.dateOfBirth || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Gender</dt>
                    <dd className="text-slate-900">{agent.gender || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Disabled</dt>
                    <dd className="text-slate-900">{agent.isDisabled || 'No'}</dd>
                  </div>
                  {agent.isDisabled === 'Yes' && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-slate-500">Disability type</dt>
                      <dd className="text-slate-900">
                        {agent.disabilityType || '—'}
                      </dd>
                    </div>
                  )}
                  <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                    <dt className="text-xs text-slate-500">Residential address</dt>
                    <dd className="text-slate-900 mt-0.5">
                      {agent.residentialAddress || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Street number</dt>
                    <dd className="text-slate-900">{agent.streetNumber || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Street name</dt>
                    <dd className="text-slate-900">{agent.streetName || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Suburb</dt>
                    <dd className="text-slate-900">{agent.suburb || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Town/city</dt>
                    <dd className="text-slate-900">{agent.townCity || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Postal code</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.postalCode || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Province</dt>
                    <dd className="text-slate-900">{agent.province || '—'}</dd>
                  </div>
                </dl>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  03 · Contact Channels
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-xs text-slate-500">Email</dt>
                    <dd className="text-slate-900 font-medium break-all">
                      {agent.emailAddress || agent.email}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Cellphone number</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {(agent.cellphoneNumber || '').replace(/\s+/g, '')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">WhatsApp number</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.whatsappNumber
                        ? agent.whatsappNumber.replace(/\s+/g, '')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Next of kin name</dt>
                    <dd className="text-slate-900">
                      {agent.nextOfKinName || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">
                      Next of Kin contact number
                    </dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {agent.nextOfKinContactNumber
                        ? agent.nextOfKinContactNumber.replace(/\s+/g, '')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">
                      Next of Kin relationship
                    </dt>
                    <dd className="text-slate-900">
                      {agent.nextOfKinRelationship || '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">Your comments</dt>
                    <dd className="text-slate-700 mt-0.5">
                      {agent.yourComments || 'No comments recorded.'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  04 · Kit
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-xs text-slate-500">T-shirt style</dt>
                    <dd className="text-slate-900">{agent.tShirtStyle}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">T-shirt size</dt>
                    <dd className="text-slate-900">{agent.tShirtSize}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Hat size</dt>
                    <dd className="text-slate-900">{agent.hatSize || '—'}</dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {tab === 'banking' && (
            <div className="space-y-6">
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Current Registered Bank Account
                  </h3>
                  <button
                    type="button"
                    onClick={() => setRevealAcct((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    {revealAcct ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hide Number
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Reveal Number
                      </>
                    )}
                  </button>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Bank name and code</dt>
                    <dd className="font-medium text-slate-900">
                      {agent.bankNameAndCode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Account holder name</dt>
                    <dd className="font-medium text-slate-900">
                      {agent.accountHolderName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Account type</dt>
                    <dd className="text-slate-900">{agent.accountType}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Account number</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900">
                      {revealAcct
                        ? agent.accountNumber
                        : maskAccountNumber(agent.accountNumber)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Banking Confirmations
                </h3>
                {agentConfirmations.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No banking confirmations recorded yet.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-200">
                    {agentConfirmations.map((conf) => (
                      <div
                        key={conf.confirmationId}
                        className="p-4 flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-semibold text-slate-900">
                              {conf.actionKind === 'updated_banking'
                                ? 'Banking Updated'
                                : 'Confirmed Existing'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatTimestamp(conf.updatedAt || conf.submittedAt)}
                            </span>
                          </div>
                          <p className="text-sm text-slate-800">
                            {conf.bankNameAndCode} ·{' '}
                            <span className="font-mono tabular-nums">
                              {revealAcct
                                ? conf.accountNumber
                                : maskAccountNumber(conf.accountNumber)}
                            </span>
                          </p>
                          {conf.previousBankSummary && (
                            <p className="text-xs text-amber-700">
                              Previous: {conf.previousBankSummary}
                            </p>
                          )}
                          {conf.reviewerNotes && (
                            <p className="text-xs text-slate-600">
                              Reviewer note: {conf.reviewerNotes}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0 space-y-1.5">
                          <VerificationStatusLabel
                            status={conf.verificationStatus}
                            isLateAfterCutoff={conf.isLateAfterCutoff}
                          />
                          {conf.bankDocId && (
                            <div>
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewDoc(conf.bankDocId!, 'Bank Proof')
                                }
                                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                              >
                                View Bank Proof
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-4">
              {/* Two-stage Document Verification Status Card */}
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Document Verification &amp; Confirmation
                    </h3>
                    <p className="text-xs text-slate-500">
                      An Admin (or a Super User acting on behalf of Admin) must verify and confirm agent documents before final Super User confirmation.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    className={`rounded-lg border p-3 ${
                      docsAdminConfirmed
                        ? 'bg-indigo-50/70 border-indigo-200'
                        : 'bg-white border-amber-200'
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                      Step 1 · Admin Verification
                    </p>
                    <DocumentConfirmationFlag
                      confirmed={docsAdminConfirmed}
                      roleLabel="Admin"
                      variant="admin"
                    />
                    <p className="text-[11px] text-slate-600 mt-1">
                      {docsAdminConfirmed
                        ? `Confirmed by ${agent.docsAdminConfirmedByName || 'Admin'}${agent.docsAdminConfirmedAt ? ` · ${agent.docsAdminConfirmedAt.replace('T', ' ').replace('Z', '')}` : ''}`
                        : 'Pending Admin review and confirmation'}
                    </p>
                  </div>

                  <div
                    className={`rounded-lg border p-3 ${
                      docsSuperConfirmed
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                      Step 2 · Super User Confirmation
                    </p>
                    <DocumentConfirmationFlag
                      confirmed={docsSuperConfirmed}
                      roleLabel="Super User"
                      variant="super"
                    />
                    <p className="text-[11px] text-slate-600 mt-1">
                      {docsSuperConfirmed
                        ? `Confirmed by ${agent.docsSuperConfirmedByName || 'Super User'}${agent.docsSuperConfirmedAt ? ` · ${agent.docsSuperConfirmedAt.replace('T', ' ').replace('Z', '')}` : ''}`
                        : docsAdminConfirmed
                          ? 'Admin Docs verified · Ready for Super User confirmation'
                          : 'Confirm Admin Docs first (by Admin or Super User)'}
                    </p>
                  </div>
                </div>

                {agent.docsVerificationNotes && (
                  <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-semibold">Review note: </span>
                    {agent.docsVerificationNotes}
                  </p>
                )}

                {isAdminOrSuper(actor.role) && (
                  <div className="space-y-2.5 pt-1">
                    <input
                      type="text"
                      value={docNotes}
                      onChange={(e) => setDocNotes(e.target.value)}
                      placeholder="Document review note (optional for confirmation, required to reset)..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />

                    {docError && (
                      <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                        {docError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {!docsAdminConfirmed ? (
                        <button
                          type="button"
                          disabled={docBusy || !hasAnyUploadedDoc}
                          onClick={handleAdminVerifyDocs}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                        >
                          {docBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {actorIsSuper
                              ? 'Verify & Confirm Admin Docs (On Behalf of Admin)'
                              : 'Verify & Confirm Documents (Admin)'}
                          </span>
                        </button>
                      ) : (
                        actorIsAdminOnly && (
                          <span className="text-xs font-medium text-indigo-700">
                            Admin verified · Waiting for Super User confirmation
                          </span>
                        )
                      )}

                      {actorIsSuper && (
                        <div className="flex flex-wrap items-center gap-2">
                          {!docsSuperConfirmed ? (
                            <button
                              type="button"
                              disabled={docBusy || !docsAdminConfirmed}
                              onClick={handleSuperConfirmDocs}
                              title={
                                !docsAdminConfirmed
                                  ? 'Confirm Admin Docs above on behalf of Admin (or wait for an Admin) first'
                                  : 'Confirm agent documents as Super User'
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                            >
                              {docBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              )}
                              <span>Confirm Documents (Super User)</span>
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4" />
                              <span>Documents Confirmed by Admin &amp; Super User</span>
                            </span>
                          )}
                        </div>
                      )}

                      {(docsAdminConfirmed || docsSuperConfirmed) && (
                        <button
                          type="button"
                          disabled={docBusy}
                          onClick={handleResetDocsVerification}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset Verification</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-200">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {agent.photoThumbUrl ? (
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
                        title="Click to expand whole profile picture"
                        className="rounded-full overflow-hidden border border-slate-200 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#0812B8] transition-all"
                      >
                        <img
                          src={agent.photoThumbUrl}
                          alt={fullName}
                          className="w-10 h-10 object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-10 h-10 rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        Agent Face Photo
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {agent.photoDocName || 'Not uploaded'}
                      </p>
                    </div>
                  </div>
                  {agent.photoDocId || agent.photoThumbUrl ? (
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
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Expand Photo
                    </button>
                  ) : (
                    <span className="text-xs text-red-700">Missing</span>
                  )}
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      ID / Passport Document
                    </p>
                    <p className="text-xs text-slate-500">
                      {agent.idDocName || 'Not uploaded yet'}
                    </p>
                  </div>
                  {agent.idDocId ? (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDoc(agent.idDocId!, 'ID / Passport Document')
                      }
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Preview ID
                    </button>
                  ) : (
                    <span className="text-xs text-red-700">Missing</span>
                  )}
                </div>

                {agent.contractDocId && (
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        Signed Contract
                      </p>
                      <p className="text-xs text-slate-500">
                        {agent.contractDocName || 'Contract on file'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDoc(agent.contractDocId!, 'Signed Contract')
                      }
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Preview Contract
                    </button>
                  </div>
                )}

                {agentConfirmations
                  .filter((c) => Boolean(c.bankDocId))
                  .map((c) => (
                    <div
                      key={c.confirmationId}
                      className="p-4 flex items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          Bank Statement / Proof
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.bankDocName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewDoc(c.bankDocId!, 'Bank Proof')
                        }
                        className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Preview
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-3">
              {agentLogs.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No audit events recorded for this agent yet.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-200">
                  {agentLogs.map((log) => (
                    <div key={log.logId} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>
                          <span className="font-medium text-slate-900">
                            {log.actorName}
                          </span>{' '}
                          ({log.actorRole.replace('_', ' ')})
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatTimestamp(log.timestamp)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800">{log.summary}</p>
                      {log.changes.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg overflow-hidden">
                          <table className="w-full text-xs">
                            <tbody className="divide-y divide-slate-200">
                              {log.changes.map((chg, idx) => (
                                <tr key={idx}>
                                  <td className="px-3 py-1.5 font-medium text-slate-700 w-1/3">
                                    {chg.field}
                                  </td>
                                  <td className="px-3 py-1.5 text-slate-500 line-through w-1/3 break-all">
                                    {chg.previousValue}
                                  </td>
                                  <td className="px-3 py-1.5 text-slate-900 font-medium w-1/3 break-all">
                                    {chg.newValue}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
