import { useState } from 'react';
import { AgentSignUp } from './components/AgentSignUp';
import { ApplicationsDashboard } from './components/ApplicationsDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OnboardingWizard } from './components/OnboardingWizard';
import { TopBar, type ActiveView } from './components/TopBar';
import { hydrateOnboardingState } from './services/applicationsStore';
import { authenticateAgent } from './services/mtnGateway';
import {
  CEREBUS_DEALER_CODE,
  createEmptyOnboardingState,
  getDailySessionId,
  type AgentSessionInfo,
  type CerebusAgentRecord,
  type OnboardingState,
  type PersistedApplication,
} from './types/onboarding';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('signup');
  const [agentSession, setAgentSession] = useState<AgentSessionInfo | null>(null);
  const [wizardSeed, setWizardSeed] = useState<OnboardingState>(() =>
    createEmptyOnboardingState()
  );

  const handleSignUpComplete = (session: AgentSessionInfo) => {
    setAgentSession(session);
    setWizardSeed(createEmptyOnboardingState(session));
    setActiveView('wizard');
  };

  const handleNewApplication = () => {
    setWizardSeed(createEmptyOnboardingState(agentSession));
    setActiveView('wizard');
  };

  const handleResumeDraft = (app: PersistedApplication) => {
    setWizardSeed(hydrateOnboardingState(app));
    setActiveView('wizard');
  };

  const handleStartWithAgent = async (agent: CerebusAgentRecord) => {
    const authRes = await authenticateAgent(agent.agentCode);
    const session: AgentSessionInfo = {
      agentCode: agent.agentCode,
      dailySessionId: getDailySessionId(),
      dealerCode: CEREBUS_DEALER_CODE,
      gatewayMode: authRes.ok ? (authRes.live ? 'live' : 'demo') : 'offline',
      signedUpAt: new Date().toISOString(),
      agentName: agent.fullName,
      complianceStatus: agent.complianceStatus,
      cerebusVerified: true,
    };
    setAgentSession(session);
    setWizardSeed(createEmptyOnboardingState(session));
    setActiveView('wizard');
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white text-[#1A1A1A]">
        <TopBar
          activeView={activeView}
          onNavigate={setActiveView}
          onNewApplication={handleNewApplication}
        />

        {activeView === 'signup' ? (
          <AgentSignUp
            activeSession={agentSession}
            onComplete={handleSignUpComplete}
            onContinueExisting={() => setActiveView('wizard')}
          />
        ) : activeView === 'wizard' ? (
          <OnboardingWizard
            initialState={wizardSeed}
            onResetSession={handleNewApplication}
            onOpenDashboard={() => setActiveView('dashboard')}
          />
        ) : (
          <ApplicationsDashboard
            onResumeDraft={handleResumeDraft}
            onNewApplication={handleNewApplication}
            onStartWithAgent={(agent) => void handleStartWithAgent(agent)}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
