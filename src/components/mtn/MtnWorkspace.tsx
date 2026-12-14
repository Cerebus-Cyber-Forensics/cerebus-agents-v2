import { useCallback, useEffect, useState } from 'react';
import { hydrateOnboardingState } from '../../services/mtnApplicationsStore';
import { authenticateAgent } from '../../services/mtnGateway';
import type {
  AgentRecord,
  MonthlyConfirmation,
  UserAccount,
} from '../../types';
import {
  CEREBUS_DEALER_CODE,
  createEmptyOnboardingState,
  getDailySessionId,
  type MtnAgentSessionInfo,
  type OnboardingState,
  type PersistedMtnApplication,
} from '../../types/mtnOnboarding';
import { getAgentFullName } from '../../utils/cycleUtils';
import type { ExpandedPhotoTarget } from '../PhotoLightboxModal';
import { MtnAgentIdentityBanner } from './MtnAgentIdentityBanner';
import {
  MtnApplicationsDashboard,
  type MtnDashboardTab,
} from './MtnApplicationsDashboard';
import { MtnOnboardingWizard } from './MtnOnboardingWizard';
import { MtnTopBar, type MtnActiveView } from './MtnTopBar';

interface MtnWorkspaceProps {
  actor: UserAccount;
  selfAgent: AgentRecord | null;
  agents: AgentRecord[];
  confirmations: MonthlyConfirmation[];
  activeCycle: string;
  onReturnToCerebus: () => void;
  onExpandPhoto: (photo: ExpandedPhotoTarget) => void;
  onToast: (message: string) => void;
}

function buildSessionFromAgent(
  agent: AgentRecord,
  gatewayMode: MtnAgentSessionInfo['gatewayMode'] = 'demo',
): MtnAgentSessionInfo {
  const complianceLabel =
    agent.status === 'inactive'
      ? 'Inactive'
      : agent.docsAdminConfirmed && agent.docsSuperConfirmed
        ? 'Docs Verified'
        : agent.status === 'pending_review'
          ? 'Pending Review'
          : 'Active Agent';

  return {
    agentCode: agent.cerebusAgentCode,
    dailySessionId: getDailySessionId(),
    dealerCode: CEREBUS_DEALER_CODE,
    gatewayMode,
    signedUpAt: new Date().toISOString(),
    cerebusAgentId: agent.agentId,
    cerebusTeamLeader: agent.cerebusTeamLeader,
    geographicArea: agent.geographicArea,
    agentName: getAgentFullName(agent),
    agentEmail: agent.emailAddress || agent.email,
    photoThumbUrl: agent.photoThumbUrl,
    photoDocId: agent.photoDocId,
    photoDocName: agent.photoDocName,
    complianceStatus: complianceLabel,
    cerebusVerified: true,
  };
}

export function MtnWorkspace({
  actor,
  selfAgent,
  agents,
  confirmations,
  activeCycle,
  onReturnToCerebus,
  onExpandPhoto,
  onToast,
}: MtnWorkspaceProps) {
  const [activeView, setActiveView] = useState<MtnActiveView>('dashboard');
  const [dashboardTab, setDashboardTab] =
    useState<MtnDashboardTab>('applications');
  const [agentSession, setAgentSession] =
    useState<MtnAgentSessionInfo | null>(() =>
      selfAgent ? buildSessionFromAgent(selfAgent, 'demo') : null,
    );
  const [activeAppState, setActiveAppState] =
    useState<OnboardingState | null>(null);

  // Sync linked agent profile details when Firestore data updates
  useEffect(() => {
    if (!selfAgent) return;
    setAgentSession((prev) => {
      if (
        prev &&
        prev.cerebusAgentId &&
        prev.cerebusAgentId !== selfAgent.agentId
      ) {
        return prev;
      }
      return buildSessionFromAgent(
        selfAgent,
        prev?.gatewayMode ?? 'demo',
      );
    });
  }, [selfAgent]);

  // Authenticate the active agent code quietly against /api/mtn/authenticate
  useEffect(() => {
    const code = agentSession?.agentCode;
    if (!code) return;
    let active = true;
    void authenticateAgent(code).then((res) => {
      if (!active) return;
      const mode: MtnAgentSessionInfo['gatewayMode'] = res.ok
        ? res.live
          ? 'live'
          : 'demo'
        : 'offline';
      setAgentSession((prev) =>
        prev && prev.agentCode === code ? { ...prev, gatewayMode: mode } : prev,
      );
    });
    return () => {
      active = false;
    };
  }, [agentSession?.agentCode]);

  const handleStartNew = useCallback(() => {
    const fresh = createEmptyOnboardingState(agentSession);
    setActiveAppState(fresh);
    setActiveView('wizard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [agentSession]);

  const handleResumeDraft = useCallback((app: PersistedMtnApplication) => {
    const hydrated = hydrateOnboardingState(app);
    setActiveAppState(hydrated);
    setActiveView('wizard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleStartWithRosterAgent = useCallback(
    (agent: AgentRecord) => {
      const nextSession = buildSessionFromAgent(agent, 'demo');
      setAgentSession(nextSession);
      const fresh = createEmptyOnboardingState(nextSession);
      setActiveAppState(fresh);
      setActiveView('wizard');
      onToast(
        `Activated onboarding session for ${getAgentFullName(agent)} (${agent.cerebusAgentCode})`,
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [onToast],
  );

  const handleSelectAgentSession = useCallback(
    (agent: AgentRecord) => {
      const nextSession = buildSessionFromAgent(
        agent,
        agentSession?.gatewayMode ?? 'demo',
      );
      setAgentSession(nextSession);
      return nextSession;
    },
    [agentSession?.gatewayMode],
  );

  const handleNavigate = (view: MtnActiveView) => {
    if (view === 'wizard' && !activeAppState) {
      setActiveAppState(createEmptyOnboardingState(agentSession));
    }
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MtnTopBar
        activeView={activeView}
        onNavigate={handleNavigate}
        onReturnToCerebus={onReturnToCerebus}
      />

      {/* Agent Profile Picture and Code Banner positioned directly above dashboard/workspace */}
      <MtnAgentIdentityBanner
        session={agentSession}
        onExpandPhoto={onExpandPhoto}
      />

      {activeView === 'wizard' && (
        <MtnOnboardingWizard
          initialState={activeAppState}
          actor={actor}
          agents={agents}
          agentSession={agentSession}
          onSelectAgent={handleSelectAgentSession}
          onResetSession={handleStartNew}
          onOpenDashboard={() => {
            setDashboardTab('applications');
            setActiveView('dashboard');
          }}
        />
      )}

      {activeView === 'dashboard' && (
        <MtnApplicationsDashboard
          actor={actor}
          agents={agents}
          confirmations={confirmations}
          activeCycle={activeCycle}
          activeTab={dashboardTab}
          onTabChange={setDashboardTab}
          onResumeDraft={handleResumeDraft}
          onStartWithAgent={handleStartWithRosterAgent}
          onExpandPhoto={onExpandPhoto}
        />
      )}
    </div>
  );
}
