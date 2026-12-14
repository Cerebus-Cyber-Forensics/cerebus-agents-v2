import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowUpRight,
  BriefcaseBusiness,
  CheckCircle2,
  ClipboardCheck,
  Contrast,
  Copy,
  ExternalLink,
  FileEdit,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Shield,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AgentDossierDrawer } from './components/AgentDossierDrawer';
import { AgentFormModal } from './components/AgentFormModal';
import { AgentSignupDetailsModal } from './components/AgentSignupDetailsModal';
import { AgentsDirectoryView } from './components/AgentsDirectoryView';
import { AgentSelfServiceView } from './components/AgentSelfServiceView';
import { AuditTrailView } from './components/AuditTrailView';
import { CerebusAnimatedLogo } from './components/CerebusAnimatedLogo';
import { CerebusLoader } from './components/CerebusLoader';
import { ChangeRequestModal } from './components/ChangeRequestModal';
import { ChangeRequestsView } from './components/ChangeRequestsView';
import { DatabasePausedView } from './components/DatabasePausedView';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InviteSignupPortal } from './components/InviteSignupPortal';
import { LoginGate } from './components/LoginGate';
import { MonthlyConfirmModal } from './components/MonthlyConfirmModal';
import { MtnWorkspace } from './components/mtn/MtnWorkspace';
import { OverviewView } from './components/OverviewView';
import { PaymentVerificationView } from './components/PaymentVerificationView';
import {
  ExpandedPhotoTarget,
  PhotoLightboxModal,
} from './components/PhotoLightboxModal';
import { SignupDetailsView } from './components/SignupDetailsView';
import { SignupLinkModal } from './components/SignupLinkModal';
import { TeamAccessView } from './components/TeamAccessView';
import {
  auth,
  db,
  ensureFirestoreOnline,
  handleFirestoreError,
  IS_DATABASE_PAUSED,
  OperationType,
} from './firebase';
import {
  ensureUserProfile,
  purgeLegacySeededData,
  syncMissingRegistriesForExistingAgents,
} from './services/ledgerService';
import {
  ADMIN_ACTIVATION_EMAILS,
  AgentRecord,
  AuditLogEntry,
  ChangeRequestCategory,
  ChangeRequestRecord,
  isAdminOrSuper,
  isPrimarySuperUserAccount,
  isSuperUser,
  MonthlyConfirmation,
  OFFICIAL_TEAM_LEADERS,
  SignupDetailsRecord,
  UserAccount,
} from './types';
import { getCurrentCycleMonth } from './utils/cycleUtils';
import { getUserRoleTheme } from './utils/roleTheme';
import {
  AppThemeMode,
  THEME_OPTIONS,
  applyThemeMode,
  getStoredThemeMode,
} from './utils/themeUtils';

type NavView =
  | 'overview'
  | 'agents'
  | 'verify'
  | 'signup_details'
  | 'change_requests'
  | 'audit'
  | 'access';

function LedgerDashboard() {
  const isInviteSignupMode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('signup') === 'agent' ||
      params.get('mode') === 'signup' ||
      Boolean(params.get('invite'))
    );
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authError, setAuthError] = useState('');

  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [confirmations, setConfirmations] = useState<MonthlyConfirmation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [platformUsers, setPlatformUsers] = useState<UserAccount[]>([]);
  const [signupDetails, setSignupDetails] = useState<SignupDetailsRecord[]>([]);
  const [changeRequests, setChangeRequests] = useState<ChangeRequestRecord[]>(
    [],
  );
  const [dataLoading, setDataLoading] = useState(true);
  const [cleanupChecked, setCleanupChecked] = useState(false);
  const [registriesSynced, setRegistriesSynced] = useState(false);

  const [activeApp, setActiveApp] = useState<'cerebus' | 'mtn_onboarding'>(
    'cerebus',
  );
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [activeCycle] = useState<string>(() => getCurrentCycleMonth());

  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() =>
    getStoredThemeMode(),
  );
  const [toastMessage, setToastMessage] = useState('');

  // Modal & Drawer states
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [signupDetailsAgent, setSignupDetailsAgent] =
    useState<AgentRecord | null>(null);
  const [formModal, setFormModal] = useState<{
    mode: 'create' | 'edit';
    agent?: AgentRecord | null;
  } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    agent: AgentRecord;
    cycleMonth: string;
    existingConf?: MonthlyConfirmation | null;
  } | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    docId: string;
    title: string;
  } | null>(null);
  const [expandedPhoto, setExpandedPhoto] =
    useState<ExpandedPhotoTarget | null>(null);
  const [signupLinkOpen, setSignupLinkOpen] = useState(false);
  const [changeRequestModal, setChangeRequestModal] = useState<{
    category?: ChangeRequestCategory;
    agent?: AgentRecord | null;
    user?: UserAccount | null;
  } | null>(null);
  const [sendingVerification, setSendingVerification] = useState(false);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  const handleSelectTheme = (mode: AppThemeMode) => {
    setThemeMode(mode);
    applyThemeMode(mode);
  };

  useEffect(() => {
    if (!navDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navDrawerOpen]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(''), 4500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (IS_DATABASE_PAUSED || isInviteSignupMode) {
      setAuthReady(true);
      setDataLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserAccount(null);
        setAgents([]);
        setConfirmations([]);
        setAuditLogs([]);
        setPlatformUsers([]);
        setSignupDetails([]);
        setChangeRequests([]);
        setAuthReady(true);
        setDataLoading(false);
        return;
      }

      setAuthError('');
      try {
        const profile = await ensureUserProfile(fbUser);
        setUserAccount(profile);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to load user profile.',
        );
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [isInviteSignupMode]);

  // Firestore real-time listeners (only attached once authenticated in dashboard mode)
  useEffect(() => {
    if (IS_DATABASE_PAUSED || !userAccount || isInviteSignupMode) return;

    const isInactiveAccount =
      userAccount.accountStatus === 'disabled' ||
      userAccount.accountStatus === 'archived';

    if (isInactiveAccount) {
      setAgents([]);
      setConfirmations([]);
      setAuditLogs([]);
      setPlatformUsers([]);
      setSignupDetails([]);
      setChangeRequests([]);
      setDataLoading(false);
    }

    const unsubs: (() => void)[] = [];

    const reportListenerError = (
      err: unknown,
      operationType: OperationType,
      path: string,
    ) => {
      try {
        handleFirestoreError(err, operationType, path);
      } catch (wrapped) {
        setAuthError(
          wrapped instanceof Error
            ? wrapped.message
            : `Unable to load ${path}.`,
        );
        setDataLoading(false);
      }
    };

    // Always watch the signed-in user's profile doc for live role/status changes
    unsubs.push(
      onSnapshot(
        doc(db, 'users', userAccount.uid),
        (snap) => {
          if (snap.exists()) {
            const updated = snap.data() as UserAccount;
            if (
              updated.role !== userAccount.role ||
              (updated.accountStatus || 'active') !==
                (userAccount.accountStatus || 'active') ||
              (updated.teamLeaderName || '') !==
                (userAccount.teamLeaderName || '')
            ) {
              setUserAccount(updated);
            }
          } else {
            // Account was deleted by an administrator
            void signOut(auth);
          }
        },
        (err) =>
          reportListenerError(
            err,
            OperationType.GET,
            `users/${userAccount.uid}`,
          ),
      ),
    );

    if (isInactiveAccount) {
      return () => {
        for (const u of unsubs) u();
      };
    }

    setDataLoading(true);

    const buildQuery = (colName: string) => {
      const colRef = collection(db, colName);
      if (isAdminOrSuper(userAccount.role)) {
        return colRef;
      }
      if (userAccount.role === 'team_leader') {
        return query(
          colRef,
          where(
            'cerebusTeamLeader',
            '==',
            userAccount.teamLeaderName || '__unassigned__',
          ),
        );
      }
      if (auth.currentUser?.emailVerified) {
        return query(
          colRef,
          where('emailAddress', '==', userAccount.email.toLowerCase()),
        );
      }
      return query(colRef, where('ownerUid', '==', userAccount.uid));
    };

    if (isSuperUser(userAccount.role) && !cleanupChecked) {
      setCleanupChecked(true);
      void purgeLegacySeededData()
        .then((purged) => {
          if (purged > 0) {
            showToast('Removed legacy preset records from database.');
          }
        })
        .catch(() => {
          // Non-fatal cleanup
        });
    }

    unsubs.push(
      onSnapshot(
        buildQuery('agents'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as AgentRecord);
          setAgents(list);
          setDataLoading(false);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'agents'),
      ),
    );

    unsubs.push(
      onSnapshot(
        buildQuery('monthly_confirmations'),
        (snap) => {
          setConfirmations(
            snap.docs.map((d) => d.data() as MonthlyConfirmation),
          );
        },
        (err) =>
          reportListenerError(
            err,
            OperationType.LIST,
            'monthly_confirmations',
          ),
      ),
    );

    unsubs.push(
      onSnapshot(
        buildQuery('audit_logs'),
        (snap) => {
          setAuditLogs(snap.docs.map((d) => d.data() as AuditLogEntry));
        },
        (err) => reportListenerError(err, OperationType.LIST, 'audit_logs'),
      ),
    );

    if (isAdminOrSuper(userAccount.role)) {
      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as UserAccount);
            setPlatformUsers(list);
          },
          (err) => reportListenerError(err, OperationType.LIST, 'users'),
        ),
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'change_requests'),
          (snap) => {
            setChangeRequests(
              snap.docs.map((d) => d.data() as ChangeRequestRecord),
            );
          },
          (err) =>
            reportListenerError(err, OperationType.LIST, 'change_requests'),
        ),
      );
    }

    const userIsSuper =
      isSuperUser(userAccount.role) || isPrimarySuperUserAccount(userAccount);
    if (userIsSuper || userAccount.role === 'team_leader') {
      const signupQuery = userIsSuper
        ? collection(db, 'signup_details')
        : query(
            collection(db, 'signup_details'),
            where(
              'cerebusTeamLeader',
              '==',
              userAccount.teamLeaderName || '__unassigned__',
            ),
          );
      unsubs.push(
        onSnapshot(
          signupQuery,
          (snap) => {
            setSignupDetails(
              snap.docs.map((d) => d.data() as SignupDetailsRecord),
            );
          },
          (err) =>
            reportListenerError(err, OperationType.LIST, 'signup_details'),
        ),
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [userAccount, cleanupChecked, isInviteSignupMode]);

  useEffect(() => {
    if (
      !userAccount ||
      !isAdminOrSuper(userAccount.role) ||
      agents.length === 0 ||
      registriesSynced
    ) {
      return;
    }
    setRegistriesSynced(true);
    void syncMissingRegistriesForExistingAgents(agents);
  }, [userAccount, agents, registriesSynced]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.agentId === selectedAgentId) || null,
    [agents, selectedAgentId],
  );

  const teamLeaderOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...OFFICIAL_TEAM_LEADERS,
          ...agents.map((a) => a.cerebusTeamLeader).filter(Boolean),
        ]),
      ).sort(),
    [agents],
  );

  const selfAgent = useMemo(() => {
    if (!userAccount) return null;
    if (userAccount.role !== 'agent' && userAccount.role !== 'team_leader') {
      return null;
    }
    return (
      agents.find(
        (a) =>
          (userAccount.linkedAgentId &&
            a.agentId === userAccount.linkedAgentId) ||
          a.ownerUid === userAccount.uid ||
          a.emailAddress.toLowerCase() === userAccount.email.toLowerCase(),
      ) || null
    );
  }, [agents, userAccount]);

  const handleRetryProfileLoad = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setAuthError('');
    setAuthReady(false);
    try {
      await ensureFirestoreOnline();
      const profile = await ensureUserProfile(fbUser);
      setUserAccount(profile);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to load user profile.',
      );
    } finally {
      setAuthReady(true);
    }
  };

  useEffect(() => {
    if (!authError || userAccount || !auth.currentUser) return;
    const handleBackOnline = () => {
      void handleRetryProfileLoad();
    };
    window.addEventListener('online', handleBackOnline);
    return () => window.removeEventListener('online', handleBackOnline);
  }, [authError, userAccount]);

  if (IS_DATABASE_PAUSED) {
    return <DatabasePausedView />;
  }

  if (isInviteSignupMode) {
    return <InviteSignupPortal />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <CerebusLoader label="Authenticating Cerebus Session..." />
      </div>
    );
  }

  if (!userAccount) {
    if (auth.currentUser && authError) {
      const isOfflineError =
        authError.toLowerCase().includes('offline') ||
        authError.toLowerCase().includes('unavailable');
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 text-center">
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-slate-900">
                {isOfflineError
                  ? 'Connection to Ledger Interrupted'
                  : 'Unable to Load Session Profile'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isOfflineError
                  ? 'Could not reach the database server right now. Check your internet connection and retry.'
                  : 'Your account is signed in, but we could not load your profile permissions. Please retry or sign out and back in.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => void handleRetryProfileLoad()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
              >
                <span>Retry Connection</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <LoginGate />;
  }

  if (
    userAccount.accountStatus === 'disabled' ||
    userAccount.accountStatus === 'archived'
  ) {
    const isArchived = userAccount.accountStatus === 'archived';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 text-center">
          <div className="w-11 h-11 rounded-full bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-slate-900">
              {isArchived ? 'Account Archived' : 'Account Disabled'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Access for <span className="font-medium text-slate-900">{userAccount.email}</span> has been{' '}
              {isArchived ? 'archived' : 'disabled'} by a Cerebus administrator. Please contact operations if you need your access restored.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  const isStaff =
    isAdminOrSuper(userAccount.role) || userAccount.role === 'team_leader';
  const roleTheme = getUserRoleTheme(userAccount.role);
  const profileInitials = (
    userAccount.displayName ||
    userAccount.email ||
    'U'
  )
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const canViewSignupDetails =
    isSuperUser(userAccount.role) ||
    isPrimarySuperUserAccount(userAccount) ||
    userAccount.role === 'team_leader';

  const actorIsAdminOnly =
    userAccount.role === 'admin' && !isPrimarySuperUserAccount(userAccount);
  const pendingChangeRequestsCount = changeRequests.filter(
    (r) => r.status === 'pending',
  ).length;

  const navItems: { id: NavView; label: string; icon: typeof LayoutDashboard }[] =
    isStaff
      ? [
          { id: 'overview', label: 'Overview', icon: LayoutDashboard },
          { id: 'agents', label: 'Agents', icon: Users },
          { id: 'verify', label: 'Verify Payments', icon: ClipboardCheck },
          ...(canViewSignupDetails
            ? [
                {
                  id: 'signup_details' as const,
                  label: 'Signup Details',
                  icon: KeyRound,
                },
              ]
            : []),
          ...(isAdminOrSuper(userAccount.role)
            ? [
                {
                  id: 'change_requests' as const,
                  label:
                    pendingChangeRequestsCount > 0
                      ? `Change Requests (${pendingChangeRequestsCount})`
                      : 'Change Requests',
                  icon: FileEdit,
                },
              ]
            : []),
          { id: 'audit', label: 'Audit Trail', icon: History },
          ...(isAdminOrSuper(userAccount.role)
            ? [{ id: 'access' as const, label: 'Team Access', icon: Shield }]
            : []),
        ]
      : [{ id: 'overview', label: 'My Dossier', icon: UserCheck }];

  const currentNavTitle =
    navItems.find((item) => item.id === activeView)?.label || 'Overview';

  const handleSignOut = async () => {
    setActiveApp('cerebus');
    await signOut(auth);
  };

  if (activeApp === 'mtn_onboarding') {
    return (
      <>
        <MtnWorkspace
          actor={userAccount}
          selfAgent={selfAgent}
          agents={agents}
          confirmations={confirmations}
          activeCycle={activeCycle}
          onReturnToCerebus={() => setActiveApp('cerebus')}
          onExpandPhoto={(photo) => setExpandedPhoto(photo)}
          onToast={showToast}
        />
        <PhotoLightboxModal
          target={expandedPhoto}
          onClose={() => setExpandedPhoto(null)}
        />
        {toastMessage && (
          <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl border border-slate-700 flex items-center gap-2.5 max-w-md shadow-lg">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-medium">{toastMessage}</span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Slide-out Navigation Drawer (All Screen Sizes) */}
      <div
        aria-hidden={!navDrawerOpen}
        className={`fixed inset-0 z-50 transition-opacity duration-200 ${
          navDrawerOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          onClick={() => setNavDrawerOpen(false)}
          className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Drawer"
          className={`relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 shadow-2xl flex flex-col transition-transform duration-200 ease-out ${
            navDrawerOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <CerebusAnimatedLogo variant="horizontal" size="md" />
            <button
              type="button"
              onClick={() => setNavDrawerOpen(false)}
              aria-label="Close navigation drawer"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveView(item.id);
                    setNavDrawerOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0812B8]/8 text-[#0812B8]'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="pt-3 mt-3 border-t border-slate-200">
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Connected App
              </div>
              <button
                type="button"
                onClick={() => {
                  setNavDrawerOpen(false);
                  setActiveApp('mtn_onboarding');
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-bold text-[#1A1A1A] bg-[#FFCB05] hover:bg-[#F5B700] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <BriefcaseBusiness className="w-4 h-4 shrink-0" />
                  <span className="truncate">MTN Skhokho Onboarding</span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </nav>

          {isStaff && (
            <div className="px-3 pb-3">
              <a
                href="/guides/cerebus-team-leader-guide.pdf"
                download="Cerebus-Team-Leader-Guide.pdf"
                onClick={() => setNavDrawerOpen(false)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium rounded-lg border border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100/80 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="truncate font-semibold">Team Leader Guide</span>
                </span>
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                  PDF
                </span>
              </a>
            </div>
          )}

          {/* Theme Setting inside Drawer */}
          <div className="px-4 py-3 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Theme Setting
              </span>
              <span className="text-[11px] text-slate-500 capitalize">
                {THEME_OPTIONS.find((t) => t.id === themeMode)?.description}
              </span>
            </div>
            <div
              role="group"
              aria-label="Theme setting"
              className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200"
            >
              {THEME_OPTIONS.map((option) => {
                const selected = themeMode === option.id;
                const ThemeIcon =
                  option.id === 'white'
                    ? Sun
                    : option.id === 'black'
                      ? Moon
                      : Contrast;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSelectTheme(option.id)}
                    aria-pressed={selected}
                    className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ThemeIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 border-t border-slate-200 space-y-3">
            <div
              className={`rounded-xl border p-3 transition-colors ${roleTheme.cardBg} ${roleTheme.cardBorder}`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0 ${roleTheme.avatarBg}`}
                >
                  {profileInitials}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-semibold truncate ${roleTheme.nameText}`}
                  >
                    {userAccount.displayName}
                  </p>
                  <p className={`text-xs truncate ${roleTheme.emailText}`}>
                    {userAccount.email}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${roleTheme.dotBg}`}
                    />
                    <span
                      className={`text-xs font-semibold truncate ${roleTheme.roleText}`}
                    >
                      {roleTheme.label}
                      {userAccount.teamLeaderName
                        ? ` · ${userAccount.teamLeaderName}`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Top Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setNavDrawerOpen(true)}
              aria-label="Open navigation drawer"
              aria-expanded={navDrawerOpen}
              className="inline-flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
              <span className="hidden sm:inline">Menu</span>
            </button>
            <CerebusAnimatedLogo
              variant="horizontal"
              size="sm"
              className="hidden md:inline-flex shrink-0"
            />
            <span className="hidden md:inline-block h-4 w-px bg-slate-200 shrink-0" />
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">
                Operations
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {currentNavTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveApp('mtn_onboarding')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#1A1A1A] bg-[#FFCB05] hover:bg-[#F5B700] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BriefcaseBusiness className="w-3.5 h-3.5" />
              <span>MTN Skhokho Onboarding</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => setSignupLinkOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Signup Link</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto space-y-6">
          {authError && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
              {authError}
            </div>
          )}

          {dataLoading ? (
            <CerebusLoader label="Synchronizing Agent & Payment Ledger..." />
          ) : isStaff ? (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  agents={agents}
                  confirmations={confirmations}
                  activeCycle={activeCycle}
                  onNavigate={setActiveView}
                />
              )}

              {activeView === 'agents' && (
                <AgentsDirectoryView
                  agents={agents}
                  confirmations={confirmations}
                  activeCycle={activeCycle}
                  actor={userAccount}
                  onOpenSignupLink={() => setSignupLinkOpen(true)}
                  onViewAgent={(agent) => setSelectedAgentId(agent.agentId)}
                  onExpandPhoto={(photo) => setExpandedPhoto(photo)}
                  onConfirmBanking={(agent, cycleMonth, existingConf) =>
                    setConfirmModal({ agent, cycleMonth, existingConf })
                  }
                  onToast={showToast}
                />
              )}

              {activeView === 'verify' && (
                <PaymentVerificationView
                  agents={agents}
                  confirmations={confirmations}
                  activeCycle={activeCycle}
                  actor={userAccount}
                  onPreviewDoc={(docId, title) =>
                    setPreviewDoc({ docId, title })
                  }
                  onSelectAgent={(agent) => setSelectedAgentId(agent.agentId)}
                  onToast={showToast}
                />
              )}

              {activeView === 'signup_details' && canViewSignupDetails && (
                <SignupDetailsView
                  agents={agents}
                  signupDetails={signupDetails}
                  platformUsers={platformUsers}
                  actor={userAccount}
                  onViewSignupDetails={(agent) => setSignupDetailsAgent(agent)}
                  onViewDossier={(agent) => setSelectedAgentId(agent.agentId)}
                  onExpandPhoto={(photo) => setExpandedPhoto(photo)}
                  onToast={showToast}
                />
              )}

              {activeView === 'change_requests' &&
                isAdminOrSuper(userAccount.role) && (
                  <ChangeRequestsView
                    requests={changeRequests}
                    actor={userAccount}
                    onNewRequest={() =>
                      setChangeRequestModal({ category: 'personal_info' })
                    }
                    onViewAgent={(agentId) => setSelectedAgentId(agentId)}
                    onToast={showToast}
                  />
                )}

              {activeView === 'audit' && <AuditTrailView auditLogs={auditLogs} />}

              {activeView === 'access' && isAdminOrSuper(userAccount.role) && (
                <TeamAccessView
                  users={platformUsers}
                  agents={agents}
                  actor={userAccount}
                  teamLeaderOptions={teamLeaderOptions}
                  onRequestChange={({ category, user }) =>
                    setChangeRequestModal({
                      category,
                      user: user || null,
                    })
                  }
                  onToast={showToast}
                />
              )}
            </>
          ) : ADMIN_ACTIVATION_EMAILS.includes(
              userAccount.email.toLowerCase(),
            ) ? (
            <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900">
                <Shield className="w-5 h-5 text-[#0812B8]" />
                <span>Grant Admin or Super User Role in Firestore</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Signed in as{' '}
                <span className="font-medium text-slate-900">
                  {userAccount.email}
                </span>
                . Because Email/Password sign-in has no email verification, Firestore security rules require setting your{' '}
                <code className="px-1.5 py-0.5 bg-slate-100 rounded text-xs font-mono">
                  role
                </code>{' '}
                field to{' '}
                <code className="px-1.5 py-0.5 bg-slate-100 rounded text-xs font-mono">
                  "super_user"
                </code>{' '}
                or{' '}
                <code className="px-1.5 py-0.5 bg-slate-100 rounded text-xs font-mono">
                  "admin"
                </code>{' '}
                once in Firebase Console. This screen will unlock automatically as soon as you save it.
              </p>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-slate-800 break-all">
                  users/{userAccount.uid}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(userAccount.uid)
                      .then(() => showToast('Copied user UID to clipboard.'));
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy UID</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {auth.currentUser && !auth.currentUser.emailVerified && (
                  <button
                    type="button"
                    disabled={sendingVerification}
                    onClick={() => {
                      if (!auth.currentUser) return;
                      setSendingVerification(true);
                      void sendEmailVerification(auth.currentUser)
                        .then(() =>
                          showToast(
                            `Verification email sent to ${userAccount.email}. Verify your inbox, then click Refresh & Check.`,
                          ),
                        )
                        .catch((err) =>
                          setAuthError(
                            err instanceof Error
                              ? err.message
                              : 'Unable to send verification email.',
                          ),
                        )
                        .finally(() => setSendingVerification(false));
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {sendingVerification
                        ? 'Sending Verification...'
                        : 'Send Verification Email'}
                    </span>
                  </button>
                )}
                <a
                  href={`https://console.firebase.google.com/project/grand-shadow-5f900/firestore/databases/ai-studio-c0c531e2-5306-4249-b62f-f7845f7dc03e/data/~2Fusers~2F${encodeURIComponent(userAccount.uid)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Open User Doc in Firebase Console</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (!auth.currentUser) {
                      window.location.reload();
                      return;
                    }
                    void auth.currentUser
                      .reload()
                      .then(() => auth.currentUser!.getIdToken(true))
                      .then(() => ensureUserProfile(auth.currentUser!))
                      .then((updated) => {
                        setUserAccount(updated);
                        if (updated.role === 'agent') {
                          window.location.reload();
                        }
                      })
                      .catch(() => window.location.reload());
                  }}
                  className="inline-flex items-center px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  Refresh &amp; Check
                </button>
              </div>
            </div>
          ) : (
            <AgentSelfServiceView
              agent={selfAgent}
              confirmations={confirmations}
              auditLogs={auditLogs}
              activeCycle={activeCycle}
              actor={userAccount}
              onEditPersonal={(agent) => setFormModal({ mode: 'edit', agent })}
              onConfirmBanking={(agent, cycleMonth, existingConf) =>
                setConfirmModal({ agent, cycleMonth, existingConf })
              }
              onPreviewDoc={(docId, title) => setPreviewDoc({ docId, title })}
              onExpandPhoto={(photo) => setExpandedPhoto(photo)}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      {selectedAgent && (
        <AgentDossierDrawer
          agent={selectedAgent}
          confirmations={confirmations}
          auditLogs={auditLogs}
          activeCycle={activeCycle}
          actor={userAccount}
          onClose={() => setSelectedAgentId(null)}
          onEditPersonal={(agent) => {
            if (actorIsAdminOnly) {
              setChangeRequestModal({ category: 'personal_info', agent });
              return;
            }
            setFormModal({ mode: 'edit', agent });
          }}
          onRequestChange={(agent, category) =>
            setChangeRequestModal({
              category: category || 'personal_info',
              agent,
            })
          }
          onConfirmBanking={(agent, cycleMonth, existingConf) =>
            setConfirmModal({ agent, cycleMonth, existingConf })
          }
          onPreviewDoc={(docId, title) => setPreviewDoc({ docId, title })}
          onExpandPhoto={(photo) => setExpandedPhoto(photo)}
          onViewSignupDetails={(agent) => setSignupDetailsAgent(agent)}
          onAgentDeleted={() => setSelectedAgentId(null)}
          onToast={showToast}
        />
      )}

      {signupDetailsAgent && canViewSignupDetails && (
        <AgentSignupDetailsModal
          agent={signupDetailsAgent}
          signupDetail={
            signupDetails.find(
              (s) => s.agentId === signupDetailsAgent.agentId,
            ) || null
          }
          linkedUser={
            platformUsers.find(
              (u) =>
                u.uid === signupDetailsAgent.ownerUid ||
                u.linkedAgentId === signupDetailsAgent.agentId,
            ) || null
          }
          actor={userAccount}
          onPreviewDoc={(docId, title) => setPreviewDoc({ docId, title })}
          onExpandPhoto={(photo) => setExpandedPhoto(photo)}
          onClose={() => setSignupDetailsAgent(null)}
          onToast={showToast}
        />
      )}

      {formModal && (
        <AgentFormModal
          mode={formModal.mode}
          initialAgent={formModal.agent}
          activeCycle={activeCycle}
          actor={userAccount}
          allAgents={agents}
          onClose={() => setFormModal(null)}
          onSuccess={showToast}
        />
      )}

      {confirmModal && (
        <MonthlyConfirmModal
          agent={confirmModal.agent}
          cycleMonth={confirmModal.cycleMonth}
          existingConfirmation={confirmModal.existingConf}
          actor={userAccount}
          onClose={() => setConfirmModal(null)}
          onSuccess={showToast}
        />
      )}

      <DocumentPreviewModal
        docId={previewDoc?.docId || null}
        docTitle={previewDoc?.title}
        onClose={() => setPreviewDoc(null)}
      />

      <PhotoLightboxModal
        target={expandedPhoto}
        onClose={() => setExpandedPhoto(null)}
      />

      {signupLinkOpen && (
        <SignupLinkModal
          activeCycle={activeCycle}
          actor={userAccount}
          onClose={() => setSignupLinkOpen(false)}
          onToast={showToast}
        />
      )}

      {changeRequestModal && (
        <ChangeRequestModal
          actor={userAccount}
          agents={agents}
          users={platformUsers}
          initialCategory={changeRequestModal.category}
          initialAgent={changeRequestModal.agent}
          initialUser={changeRequestModal.user}
          onClose={() => setChangeRequestModal(null)}
          onSuccess={showToast}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl border border-slate-700 flex items-center gap-2.5 max-w-md shadow-lg">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-medium">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => {
      setMapsQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <LedgerDashboard />
    </ErrorBoundary>
  );
}
