import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  Info,
  Lock,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { saveMtnApplicationRecord } from '../../services/mtnApplicationsStore';
import {
  authenticateAgent,
  getActiveAgentNumber,
  maskEmail,
  maskPhone,
  sendOtpRequest,
  submitUserApplicationRequest,
  uploadDocumentRequest,
  validateOtpRequest,
} from '../../services/mtnGateway';
import { isAdminOrSuper, type AgentRecord, type UserAccount } from '../../types';
import {
  CEREBUS_DEALER_CODE,
  createEmptyOnboardingState,
  generateOtpKey,
  type MtnAgentSessionInfo,
  type OnboardingState,
  type ScreenId,
} from '../../types/mtnOnboarding';
import { getAgentFullName } from '../../utils/cycleUtils';
import { MtnStepIndicator } from './MtnStepIndicator';
import { MtnWebcamCapture } from './MtnWebcamCapture';

interface MtnOnboardingWizardProps {
  initialState: OnboardingState | null;
  actor: UserAccount;
  agents?: AgentRecord[];
  agentSession?: MtnAgentSessionInfo | null;
  onSelectAgent?: (agent: AgentRecord) => MtnAgentSessionInfo;
  onResetSession: () => void;
  onOpenDashboard: () => void;
}

function buildHistoryForStep(state: OnboardingState): ScreenId[] {
  const step = state.currentStep || 's-agent';
  const order: ScreenId[] = ['s-agent', 's-sim', 's-otp', 's-role'];
  if (state.roleType === 'owner') {
    order.push('s-personal', 's-verify-method');
    if (state.verifyMethod === 'photo') order.push('s-take-photo');
    else order.push('s-upload-id');
    if (step === 's-review-photo') order.push('s-review-photo');
  }
  order.push('s-business', 's-success');

  const idx = order.indexOf(step);
  if (idx <= 0) return ['s-agent'];
  return order.slice(0, idx + 1);
}

export function MtnOnboardingWizard({
  initialState,
  actor,
  agents = [],
  agentSession = null,
  onSelectAgent,
  onResetSession,
  onOpenDashboard,
}: MtnOnboardingWizardProps) {
  const isAdminOrSuperUser = isAdminOrSuper(actor.role);
  const isAgentRoleLocked = !isAdminOrSuperUser;

  const [state, setState] = useState<OnboardingState>(() => {
    const base = initialState ?? createEmptyOnboardingState(agentSession);
    if (!isAdminOrSuperUser && !base.agentType) {
      return { ...base, agentType: 'external' };
    }
    return base;
  });
  const [history, setHistory] = useState<ScreenId[]>(() =>
    initialState ? buildHistoryForStep(initialState) : ['s-agent'],
  );
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string>('');
  const [otpStatus, setOtpStatus] = useState<{
    msg: string;
    kind: 'idle' | 'sending' | 'ok' | 'error';
  }>({
    msg: '',
    kind: 'idle',
  });
  const [otpSeconds, setOtpSeconds] = useState<number>(0);
  const [showIdNumber, setShowIdNumber] = useState(false);
  const [showPrivacyInfo, setShowPrivacyInfo] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string>('');

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const idFileInputRef = useRef<HTMLInputElement | null>(null);
  const empFileInputRef = useRef<HTMLInputElement | null>(null);

  const currentScreen = history[history.length - 1];

  useEffect(() => {
    if (initialState) {
      setState(
        !isAdminOrSuperUser && !initialState.agentType
          ? { ...initialState, agentType: 'external' }
          : initialState,
      );
      setHistory(buildHistoryForStep(initialState));
    } else {
      const fresh = createEmptyOnboardingState(agentSession);
      setState(
        !isAdminOrSuperUser && !fresh.agentType
          ? { ...fresh, agentType: 'external' }
          : fresh,
      );
      setHistory(['s-agent']);
    }
    setInlineError('');
    setOtpStatus({ msg: '', kind: 'idle' });
    setConfirmReset(false);
  }, [initialState, isAdminOrSuperUser]);

  // Enforce locked Cerebus agent code for Agents and Team Leads when session loads or updates
  useEffect(() => {
    if (!isAgentRoleLocked || !agentSession?.agentCode) return;
    const sessionCode = agentSession.agentCode.trim();
    const isSixDigitNumeric = /^\d{6}$/.test(sessionCode);

    setState((prev) => {
      const mustEnforceAgent = actor.role === 'agent';
      const hasNoCodeYet = !prev.cerebusAgentCode && !prev.agentNumber && !prev.oracleNumber;
      if (!mustEnforceAgent && !hasNoCodeYet) return prev;

      const nextType = isSixDigitNumeric ? 'internal' : 'external';
      const nextOracle = isSixDigitNumeric ? sessionCode : '';
      const nextAgentNum = !isSixDigitNumeric ? sessionCode : '';

      if (
        prev.cerebusAgentCode === sessionCode &&
        prev.agentType === nextType &&
        prev.oracleNumber === nextOracle &&
        prev.agentNumber === nextAgentNum
      ) {
        return prev;
      }

      return {
        ...prev,
        cerebusAgentId: agentSession.cerebusAgentId ?? prev.cerebusAgentId,
        cerebusAgentCode: sessionCode,
        cerebusTeamLeader:
          agentSession.cerebusTeamLeader ?? prev.cerebusTeamLeader,
        agentType: nextType,
        oracleNumber: nextOracle,
        agentNumber: nextAgentNum,
      };
    });
  }, [
    actor.role,
    agentSession?.agentCode,
    agentSession?.cerebusAgentId,
    agentSession?.cerebusTeamLeader,
    isAgentRoleLocked,
  ]);

  useEffect(() => {
    if (otpSeconds <= 0) return;
    const id = window.setInterval(() => {
      setOtpSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [otpSeconds]);

  const persistDraft = useCallback(
    async (nextState: OnboardingState, explicit = false) => {
      if (nextState.status === 'submitted') return;
      try {
        await saveMtnApplicationRecord(nextState, 'draft', actor);
        if (explicit) {
          setDraftNotice('Draft saved to workspace');
          window.setTimeout(() => setDraftNotice(''), 3000);
        }
      } catch {
        if (explicit) {
          setInlineError('Could not save draft right now. Please try again.');
        }
      }
    },
    [actor],
  );

  const goTo = useCallback(
    (nextScreen: ScreenId, patch?: Partial<OnboardingState>) => {
      setInlineError('');
      setState((prev) => {
        const updated: OnboardingState = {
          ...prev,
          ...patch,
          currentStep: nextScreen,
        };
        if (nextScreen !== 's-success') {
          void saveMtnApplicationRecord(updated, 'draft', actor).catch(() => {});
        }
        return updated;
      });
      setHistory((prev) =>
        prev[prev.length - 1] === nextScreen ? prev : [...prev, nextScreen],
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [actor],
  );

  const handleBack = () => {
    if (history.length <= 1) return;
    setInlineError('');
    const nextHistory = history.slice(0, -1);
    const prevScreen = nextHistory[nextHistory.length - 1];
    setHistory(nextHistory);
    setState((prev) => ({ ...prev, currentStep: prevScreen }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Field validation helpers
  const validAgent =
    (state.agentType === 'internal' && /^\d{6}$/.test(state.oracleNumber)) ||
    (state.agentType === 'external' &&
      /^[A-Za-z0-9\-_]{3,20}$/.test(state.agentNumber));

  const validSim =
    state.simType === 'personal' ||
    (state.simType === 'business' &&
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(state.email));

  const validOtp = state.otp.every((digit) => /^\d$/.test(digit));

  const validPersonal =
    state.firstName.trim().length > 0 &&
    state.surname.trim().length > 0 &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(state.personalEmail) &&
    /^[\d\s+]{9,}$/.test(state.phoneNumber) &&
    state.idType !== '' &&
    state.idNumber.trim().length >= 4 &&
    state.privacy;

  const validBusiness =
    state.businessName.trim().length >= 2 &&
    state.refNumber.trim().length >= 2 &&
    state.employmentFileName.trim().length > 0;

  const triggerOtpSend = async (isResend: boolean, baseState: OnboardingState) => {
    const channel =
      baseState.simType === 'business' &&
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(baseState.email)
        ? 'eMail'
        : 'SMS';
    const target =
      channel === 'eMail'
        ? `${maskEmail(baseState.email)}.`
        : `${maskPhone(baseState.phoneNumber)}.`;
    const otpKey =
      baseState.otpKey && !isResend ? baseState.otpKey : generateOtpKey();

    const prepared: OnboardingState = {
      ...baseState,
      otpChannel: channel,
      otpTarget: target,
      otpKey,
      otp: ['', '', '', ''],
    };
    setState(prepared);
    setOtpSeconds(300);
    setOtpStatus({
      msg: isResend ? 'Resending OTP…' : 'Sending OTP…',
      kind: 'sending',
    });

    const res = await sendOtpRequest(prepared, isResend);
    if (!res.ok) {
      setOtpStatus({
        msg: 'Could not dispatch OTP. Tap Resend to try again.',
        kind: 'error',
      });
      return;
    }

    setState((prev) => ({ ...prev, gatewayMode: res.live ? 'live' : 'demo' }));
    if (res.live) {
      setOtpStatus({
        msg: `OTP sent via ${res.channel ?? channel} to ${res.notificationIdentifier ?? target}.`,
        kind: 'ok',
      });
    } else {
      setOtpStatus({
        msg: `OTP sent in demo mode${res.otp ? ` · Use code ${res.otp}` : ''}.`,
        kind: 'ok',
      });
    }
    window.setTimeout(() => otpInputRefs.current[0]?.focus(), 200);
  };

  const handleIdFileSelect = (file: File | undefined) => {
    if (!file) return;
    setInlineError('');
    if (file.size > 5 * 1024 * 1024) {
      setInlineError('ID image must be 5 MB or smaller.');
      return;
    }
    if (!/jpeg|jpg/i.test(file.type)) {
      setInlineError('Please upload a JPEG image (.jpg or .jpeg).');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = typeof ev.target?.result === 'string' ? ev.target.result : '';
      const nextState: OnboardingState = {
        ...state,
        photoDataUrl: dataUrl,
        idFileName: file.name,
      };
      setState(nextState);
      const res = await uploadDocumentRequest(
        nextState,
        state.idType || 'smartId',
        file.name,
      );
      if (res.ok && res.documentId) {
        setState((prev) => ({ ...prev, idDocumentId: res.documentId ?? '' }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleWebcamCaptured = async (dataUrl: string, fileName: string) => {
    const nextState: OnboardingState = {
      ...state,
      photoDataUrl: dataUrl,
      idFileName: fileName,
    };
    setState(nextState);
    const res = await uploadDocumentRequest(
      nextState,
      state.idType || 'smartId',
      fileName,
    );
    const docId = res.ok && res.documentId ? res.documentId : '';
    goTo('s-review-photo', {
      photoDataUrl: dataUrl,
      idFileName: fileName,
      idDocumentId: docId,
    });
  };

  const handleEmploymentFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setInlineError('');
    if (file.size > 5 * 1024 * 1024) {
      setInlineError('Proof of employment must be 5 MB or smaller.');
      return;
    }
    const nextState: OnboardingState = {
      ...state,
      employmentFileName: file.name,
    };
    setState(nextState);
    const res = await uploadDocumentRequest(
      nextState,
      'proofOfEmployment',
      file.name,
    );
    if (res.ok && res.documentId) {
      setState((prev) => ({
        ...prev,
        employmentDocId: res.documentId ?? '',
      }));
    }
  };

  const handleContinue = async () => {
    setInlineError('');

    if (currentScreen === 's-agent') {
      const ag = getActiveAgentNumber(state);
      const matchedAgent = agents.find(
        (a) => a.cerebusAgentCode.trim().toLowerCase() === ag.toLowerCase(),
      );
      setBusyLabel('Connecting…');
      const authRes = await authenticateAgent(ag);
      setBusyLabel(null);
      const mode = authRes.ok ? (authRes.live ? 'live' : 'demo') : 'offline';
      goTo('s-sim', {
        gatewayMode: mode,
        cerebusAgentCode: matchedAgent?.cerebusAgentCode || ag,
        cerebusAgentId: matchedAgent?.agentId || state.cerebusAgentId,
        cerebusTeamLeader:
          matchedAgent?.cerebusTeamLeader || state.cerebusTeamLeader,
      });
      return;
    }

    if (currentScreen === 's-sim') {
      goTo('s-otp');
      void triggerOtpSend(false, state);
      return;
    }

    if (currentScreen === 's-otp') {
      setBusyLabel('Verifying…');
      setOtpStatus({ msg: 'Verifying OTP…', kind: 'sending' });
      const res = await validateOtpRequest(state);
      setBusyLabel(null);
      if (res.ok && res.validated) {
        setOtpStatus({
          msg: res.live ? 'OTP verified by MTN gateway.' : 'OTP verified.',
          kind: 'ok',
        });
        goTo('s-role', { otpVerified: true });
      } else {
        setOtpStatus({
          msg: 'Incorrect OTP. Please check the 4-digit code and try again.',
          kind: 'error',
        });
        setState((prev) => ({ ...prev, otp: ['', '', '', ''] }));
        otpInputRefs.current[0]?.focus();
      }
      return;
    }

    if (currentScreen === 's-role') {
      if (state.roleType === 'owner') goTo('s-personal');
      else goTo('s-business');
      return;
    }

    if (currentScreen === 's-personal') {
      goTo('s-verify-method');
      return;
    }

    if (currentScreen === 's-verify-method') {
      if (state.verifyMethod === 'photo') goTo('s-take-photo');
      else goTo('s-upload-id');
      return;
    }

    if (currentScreen === 's-take-photo') {
      goTo('s-upload-id');
      return;
    }

    if (currentScreen === 's-upload-id') {
      goTo('s-review-photo');
      return;
    }

    if (currentScreen === 's-business') {
      setBusyLabel('Submitting…');
      const res = await submitUserApplicationRequest(state);
      setBusyLabel(null);
      if (!res.ok) {
        setInlineError(
          'Could not submit application right now. Please try again.',
        );
        return;
      }
      const refId = res.applicationReferenceId || `MTN-EBU-${Date.now()}`;
      const finalState: OnboardingState = {
        ...state,
        status: 'submitted',
        currentStep: 's-success',
        applicationRef: refId,
        gatewayMode: res.live ? 'live' : 'demo',
      };
      setState(finalState);
      try {
        await saveMtnApplicationRecord(finalState, 'submitted', actor);
      } catch {
        setInlineError(
          'Submitted to MTN gateway, but failed to sync record to your dashboard.',
        );
      }
      setHistory((prev) => [...prev, 's-success']);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  let continueDisabled = true;
  let continueLabel = 'Continue';
  if (currentScreen === 's-agent') continueDisabled = !validAgent;
  else if (currentScreen === 's-sim') continueDisabled = !validSim;
  else if (currentScreen === 's-otp') continueDisabled = !validOtp;
  else if (currentScreen === 's-role') continueDisabled = !state.roleType;
  else if (currentScreen === 's-personal') continueDisabled = !validPersonal;
  else if (currentScreen === 's-verify-method')
    continueDisabled = !state.verifyMethod;
  else if (currentScreen === 's-take-photo') continueDisabled = false;
  else if (currentScreen === 's-upload-id')
    continueDisabled = !state.photoDataUrl;
  else if (currentScreen === 's-business') {
    continueDisabled = !validBusiness;
    continueLabel = 'Submit';
  }

  const hideFooter =
    currentScreen === 's-review-photo' || currentScreen === 's-success';
  const docName = state.idType === 'passport' ? 'passport' : 'ID';
  const docPage = state.idType === 'passport' ? 'last page' : 'front';

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-white pb-28">
      {/* Workspace Action Bar */}
      <div className="border-b border-slate-100 bg-slate-50/70">
        <div className="max-w-[740px] mx-auto px-5 py-2.5 flex items-center justify-between gap-4 text-xs sm:text-sm">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              disabled={history.length <= 1 || currentScreen === 's-success'}
              className="inline-flex items-center gap-1 font-medium text-slate-900 disabled:text-slate-300 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {currentScreen !== 's-success' && (
              <button
                type="button"
                onClick={() => void persistDraft(state, true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 hover:text-slate-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookmarkCheck className="w-3.5 h-3.5 text-slate-600" />
                Save draft
              </button>
            )}
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            ) : (
              <span className="inline-flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetSession();
                  }}
                  className="font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Confirm reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Wizard Container */}
      <main className="max-w-[680px] mx-auto px-5 sm:px-6 pt-10">
        {draftNotice && (
          <div
            role="status"
            className="mb-6 flex items-center gap-2 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{draftNotice}</span>
          </div>
        )}

        {inlineError && (
          <div
            role="alert"
            className="mb-6 flex items-center gap-2 text-sm font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{inlineError}</span>
          </div>
        )}

        {/* SCREEN 1: MANAGE SERVICES */}
        {currentScreen === 's-agent' && (
          <section>
            <MtnStepIndicator step={1} category="MANAGE SERVICES" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-8 [text-wrap:balance]">
              Who will be assisting you with your Business Prepaid registration?
            </h1>

            {actor.role === 'team_leader' &&
              !state.agentNumber &&
              !state.oracleNumber && (
                <div className="mb-6 border border-slate-200 rounded-xl p-4 bg-slate-50/70">
                  <label
                    htmlFor="tl-agent-picker"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Select an agent from your team roster
                  </label>
                  <select
                    id="tl-agent-picker"
                    defaultValue=""
                    onChange={(e) => {
                      const chosen = agents.find(
                        (a) => a.agentId === e.target.value,
                      );
                      if (!chosen) return;
                      onSelectAgent?.(chosen);
                      const code = chosen.cerebusAgentCode.trim();
                      const isSix = /^\d{6}$/.test(code);
                      setState((prev) => ({
                        ...prev,
                        cerebusAgentId: chosen.agentId,
                        cerebusAgentCode: code,
                        cerebusTeamLeader: chosen.cerebusTeamLeader,
                        agentType: isSix ? 'internal' : 'external',
                        oracleNumber: isSix ? code : '',
                        agentNumber: !isSix ? code : '',
                      }));
                    }}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 outline-none focus:border-slate-900"
                  >
                    <option value="">Choose team agent…</option>
                    {agents
                      .filter((a) => a.status !== 'inactive')
                      .map((a) => (
                        <option key={a.agentId} value={a.agentId}>
                          {a.cerebusAgentCode} · {getAgentFullName(a)}
                        </option>
                      ))}
                  </select>
                </div>
              )}

            <div className="space-y-6">
              <div>
                <label
                  className={`flex items-start gap-3.5 ${
                    isAgentRoleLocked && state.agentType !== 'internal'
                      ? 'opacity-50 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="agentType"
                    disabled={
                      isAgentRoleLocked && state.agentType !== 'internal'
                    }
                    checked={state.agentType === 'internal'}
                    onChange={() => {
                      if (isAgentRoleLocked) return;
                      setState((prev) => ({
                        ...prev,
                        agentType: 'internal',
                        agentNumber: '',
                        internalDealerCode: CEREBUS_DEALER_CODE,
                        externalDealerCode: CEREBUS_DEALER_CODE,
                      }));
                    }}
                    className="mt-1 w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span
                    className={`text-[17px] text-slate-900 ${state.agentType === 'internal' ? 'font-bold' : ''}`}
                  >
                    An internal MTN agent
                  </span>
                </label>

                {state.agentType === 'internal' && (
                  <div className="mt-4 ml-9 space-y-4">
                    <div>
                      {isAgentRoleLocked ? (
                        <>
                          <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2 bg-slate-50/80 flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <label className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-0.5">
                                <span>Oracle number</span>
                                <span
                                  aria-hidden="true"
                                  className="text-slate-300"
                                >
                                  ·
                                </span>
                                <span className="italic font-normal">
                                  Cerebus Agent Code
                                </span>
                              </label>
                              <input
                                type="text"
                                value={state.oracleNumber}
                                readOnly
                                aria-readonly="true"
                                className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-slate-900"
                              />
                            </div>
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </div>
                          <p className="text-xs text-slate-500 mt-1.5 ml-3">
                            <span className="italic">Cerebus Agent Code</span> (
                            {state.oracleNumber}) is locked for this agent
                          </p>
                        </>
                      ) : (
                        <>
                          <div
                            className={`border rounded-xl px-4 pt-3 pb-2 bg-white focus-within:border-slate-900 ${
                              state.oracleNumber.length > 0 &&
                              state.oracleNumber.length !== 6
                                ? 'border-red-600'
                                : 'border-slate-300'
                            }`}
                          >
                            <label className="block text-xs font-medium text-slate-500 mb-0.5">
                              Oracle number
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={state.oracleNumber}
                              onChange={(e) =>
                                setState((prev) => ({
                                  ...prev,
                                  oracleNumber: e.target.value
                                    .replace(/[^0-9]/g, '')
                                    .slice(0, 6),
                                }))
                              }
                              className="w-full outline-none text-base font-mono tabular-nums text-slate-900"
                            />
                          </div>
                          <p className="text-xs text-slate-500 mt-1.5 ml-3">
                            Enter the Agent&apos;s 6-digit Oracle number
                          </p>
                          {state.oracleNumber.length > 0 &&
                            state.oracleNumber.length !== 6 && (
                              <p className="text-xs text-red-600 mt-1 ml-3">
                                Oracle number must be exactly 6 digits.
                              </p>
                            )}
                        </>
                      )}
                    </div>

                    <div>
                      <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2 bg-slate-50/80 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <label className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-0.5">
                            <span>Dealer code</span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="italic font-normal">
                              Cerebus Dealer Code
                            </span>
                          </label>
                          <input
                            type="text"
                            value={CEREBUS_DEALER_CODE}
                            readOnly
                            aria-readonly="true"
                            placeholder="1251511"
                            className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-slate-900 placeholder:italic"
                          />
                        </div>
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                      <p className="text-xs text-slate-500 mt-1.5 ml-3">
                        <span className="italic">Cerebus Dealer Code</span> (1251511)
                        is locked for this dealer channel
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label
                  className={`flex items-start gap-3.5 ${
                    isAgentRoleLocked && state.agentType !== 'external'
                      ? 'opacity-50 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="agentType"
                    disabled={
                      isAgentRoleLocked && state.agentType !== 'external'
                    }
                    checked={state.agentType === 'external'}
                    onChange={() => {
                      if (isAgentRoleLocked) return;
                      setState((prev) => ({
                        ...prev,
                        agentType: 'external',
                        oracleNumber: '',
                        internalDealerCode: CEREBUS_DEALER_CODE,
                        externalDealerCode: CEREBUS_DEALER_CODE,
                      }));
                    }}
                    className="mt-1 w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span
                    className={`text-[17px] text-slate-900 ${state.agentType === 'external' ? 'font-bold' : ''}`}
                  >
                    An external agent
                  </span>
                </label>

                {state.agentType === 'external' && (
                  <div className="mt-4 ml-9 space-y-4">
                    <div>
                      {isAgentRoleLocked ? (
                        <>
                          <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2 bg-slate-50/80 flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <label className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-0.5">
                                <span>Agent number / Cerebus code</span>
                                <span
                                  aria-hidden="true"
                                  className="text-slate-300"
                                >
                                  ·
                                </span>
                                <span className="italic font-normal">
                                  Cerebus Agent Code
                                </span>
                              </label>
                              <input
                                type="text"
                                value={state.agentNumber}
                                readOnly
                                aria-readonly="true"
                                placeholder="Unassigned"
                                className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-slate-900 placeholder:italic"
                              />
                            </div>
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </div>
                          <p className="text-xs text-slate-500 mt-1.5 ml-3">
                            {state.agentNumber ? (
                              <>
                                <span className="italic">
                                  Cerebus Agent Code
                                </span>{' '}
                                ({state.agentNumber}) is locked for this agent
                              </>
                            ) : actor.role === 'team_leader' ? (
                              'Select an agent from your team roster above to lock this code.'
                            ) : (
                              'No Cerebus agent code is linked to your account yet.'
                            )}
                          </p>
                        </>
                      ) : (
                        <>
                          <div
                            className={`border rounded-xl px-4 pt-3 pb-2 bg-white focus-within:border-slate-900 ${
                              state.agentNumber.length > 0 &&
                              !/^[A-Za-z0-9\-_]{3,20}$/.test(state.agentNumber)
                                ? 'border-red-600'
                                : 'border-slate-300'
                            }`}
                          >
                            <label className="block text-xs font-medium text-slate-500 mb-0.5">
                              Agent number / Cerebus code
                            </label>
                            <input
                              type="text"
                              maxLength={20}
                              value={state.agentNumber}
                              onChange={(e) =>
                                setState((prev) => ({
                                  ...prev,
                                  agentNumber: e.target.value
                                    .replace(/[^A-Za-z0-9\-_]/g, '')
                                    .slice(0, 20),
                                }))
                              }
                              className="w-full outline-none text-base font-mono text-slate-900"
                            />
                          </div>
                          <p className="text-xs text-slate-500 mt-1.5 ml-3">
                            Enter the agent&apos;s Cerebus code or 4–9 digit number
                          </p>
                        </>
                      )}
                    </div>

                    <div>
                      <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2 bg-slate-50/80 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <label className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-0.5">
                            <span>Dealer code</span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="italic font-normal">
                              Cerebus Dealer Code
                            </span>
                          </label>
                          <input
                            type="text"
                            value={CEREBUS_DEALER_CODE}
                            readOnly
                            aria-readonly="true"
                            placeholder="1251511"
                            className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-slate-900 placeholder:italic"
                          />
                        </div>
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </div>
                      <p className="text-xs text-slate-500 mt-1.5 ml-3">
                        <span className="italic">Cerebus Dealer Code</span> (1251511)
                        is locked for this dealer channel
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* SCREEN 2: SIM TYPE */}
        {currentScreen === 's-sim' && (
          <section>
            <MtnStepIndicator step={2} category="SIM TYPE" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-8 [text-wrap:balance]">
              How are you registering for Business Prepaid?
            </h1>

            <div className="space-y-6">
              <div>
                <label className="flex items-start gap-3.5 cursor-pointer">
                  <input
                    type="radio"
                    name="simType"
                    checked={state.simType === 'business'}
                    onChange={() =>
                      setState((prev) => ({ ...prev, simType: 'business' }))
                    }
                    className="mt-1 w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[17px] text-slate-900 ${state.simType === 'business' ? 'font-bold' : ''}`}
                      >
                        With a Business Prepaid SIM or an Email address
                      </span>
                      <Info className="w-4 h-4 text-slate-400 shrink-0" />
                    </div>
                    <p className="text-sm text-slate-500 mt-1">
                      You&apos;ve recently bought a Business Prepaid SIM card and
                      you were asked for business documents.
                    </p>
                  </div>
                </label>

                {state.simType === 'business' && (
                  <div className="mt-4 ml-9">
                    <div
                      className={`border rounded-xl px-4 pt-3 pb-2 bg-white focus-within:border-slate-900 ${
                        state.email.length > 0 &&
                        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(state.email)
                          ? 'border-red-600'
                          : 'border-slate-300'
                      }`}
                    >
                      <label className="block text-xs font-medium text-slate-500 mb-0.5">
                        eMail address
                      </label>
                      <input
                        type="email"
                        value={state.email}
                        onChange={(e) =>
                          setState((prev) => ({ ...prev, email: e.target.value }))
                        }
                        placeholder="name@company.co.za"
                        className="w-full outline-none text-base text-slate-900"
                      />
                    </div>
                    {state.email.length > 0 &&
                      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(state.email) && (
                        <p className="text-xs text-red-600 mt-1 ml-3">
                          Enter a valid email address.
                        </p>
                      )}
                  </div>
                )}
              </div>

              <label className="flex items-start gap-3.5 cursor-pointer">
                <input
                  type="radio"
                  name="simType"
                  checked={state.simType === 'personal'}
                  onChange={() =>
                    setState((prev) => ({
                      ...prev,
                      simType: 'personal',
                      email: '',
                    }))
                  }
                  className="mt-1 w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                />
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[17px] text-slate-900 ${state.simType === 'personal' ? 'font-bold' : ''}`}
                    >
                      With a Personal Prepaid SIM
                    </span>
                    <Info className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                  <p className="text-sm text-slate-500 mt-1">
                    You&apos;ve been using a prepaid SIM card or recently bought
                    one without being asked for business documents.
                  </p>
                </div>
              </label>
            </div>
          </section>
        )}

        {/* SCREEN 2b: OTP VERIFICATION */}
        {currentScreen === 's-otp' && (
          <section className="pt-8">
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.18] tracking-tight mb-3 [text-wrap:balance]">
              A One-Time-Pin (OTP) was sent via {state.otpChannel} to{' '}
              <span className="font-mono">{state.otpTarget}</span>
            </h1>
            <p className="text-slate-500 text-base mb-12">
              The OTP is only valid for 5 minutes.
            </p>

            <div className="flex items-center gap-3.5 mb-10">
              {state.otp.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpInputRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  placeholder="0"
                  aria-label={`OTP digit ${idx + 1}`}
                  value={digit}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 1);
                    setState((prev) => {
                      const next: [string, string, string, string] = [
                        ...prev.otp,
                      ] as [string, string, string, string];
                      next[idx] = val;
                      return { ...prev, otp: next };
                    });
                    if (val && idx < 3) otpInputRefs.current[idx + 1]?.focus();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !digit && idx > 0) {
                      otpInputRefs.current[idx - 1]?.focus();
                    }
                    if (e.key === 'ArrowLeft' && idx > 0)
                      otpInputRefs.current[idx - 1]?.focus();
                    if (e.key === 'ArrowRight' && idx < 3)
                      otpInputRefs.current[idx + 1]?.focus();
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData
                      .getData('text')
                      .replace(/[^0-9]/g, '')
                      .slice(0, 4);
                    if (!pasted) return;
                    setState((prev) => ({
                      ...prev,
                      otp: [
                        pasted[0] || '',
                        pasted[1] || '',
                        pasted[2] || '',
                        pasted[3] || '',
                      ],
                    }));
                    otpInputRefs.current[Math.min(pasted.length, 3)]?.focus();
                  }}
                  className={`w-16 sm:w-20 h-[68px] sm:h-20 border rounded-lg text-center font-mono font-bold text-3xl text-slate-900 outline-none transition-colors tabular-nums ${
                    digit
                      ? 'border-slate-900'
                      : 'border-slate-300 focus:border-slate-900'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={otpSeconds > 0}
                onClick={() => void triggerOtpSend(true, state)}
                className="font-bold text-base underline text-slate-900 disabled:text-slate-400 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
              >
                Resend OTP
              </button>
              {otpSeconds > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  ({Math.floor(otpSeconds / 60)}:
                  {String(otpSeconds % 60).padStart(2, '0')} remaining)
                </span>
              )}
            </div>

            {otpStatus.msg && (
              <p
                role="status"
                className={`mt-4 text-sm font-medium ${
                  otpStatus.kind === 'error'
                    ? 'text-red-600'
                    : otpStatus.kind === 'ok'
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                }`}
              >
                {otpStatus.msg}
              </p>
            )}
          </section>
        )}

        {/* SCREEN 3: ROLE TYPE */}
        {currentScreen === 's-role' && (
          <section>
            <MtnStepIndicator step={3} category="ROLE TYPE" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-8 [text-wrap:balance]">
              What is your role in the business?
            </h1>
            <div className="space-y-6">
              <label className="flex items-center gap-3.5 cursor-pointer">
                <input
                  type="radio"
                  name="roleType"
                  checked={state.roleType === 'owner'}
                  onChange={() =>
                    setState((prev) => ({ ...prev, roleType: 'owner' }))
                  }
                  className="w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                />
                <span
                  className={`text-[17px] text-slate-900 ${state.roleType === 'owner' ? 'font-bold' : ''}`}
                >
                  I&apos;m the business owner
                </span>
              </label>

              <label className="flex items-center gap-3.5 cursor-pointer">
                <input
                  type="radio"
                  name="roleType"
                  checked={state.roleType === 'employee'}
                  onChange={() =>
                    setState((prev) => ({ ...prev, roleType: 'employee' }))
                  }
                  className="w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                />
                <span
                  className={`text-[17px] text-slate-900 ${state.roleType === 'employee' ? 'font-bold' : ''}`}
                >
                  I&apos;m an employee
                </span>
              </label>
            </div>
          </section>
        )}

        {/* SCREEN 4a: PERSONAL DETAILS */}
        {currentScreen === 's-personal' && (
          <section>
            <MtnStepIndicator step={4} category="PERSONAL DETAILS" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-3">
              Personal Details.
            </h1>
            <p className="text-slate-500 text-base mb-8">
              Ensure you have a copy of your ID or passport on hand.
            </p>

            <div className="space-y-4">
              <div className="border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  First name
                </label>
                <input
                  type="text"
                  value={state.firstName}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, firstName: e.target.value }))
                  }
                  className="w-full outline-none text-base text-slate-900"
                />
              </div>

              <div className="border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  Surname
                </label>
                <input
                  type="text"
                  value={state.surname}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, surname: e.target.value }))
                  }
                  className="w-full outline-none text-base text-slate-900"
                />
              </div>

              <div className="border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  eMail address
                </label>
                <input
                  type="email"
                  value={state.personalEmail}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      personalEmail: e.target.value,
                    }))
                  }
                  className="w-full outline-none text-base text-slate-900"
                />
              </div>

              <div className="border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  Contact number
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="e.g. 083 123 1476"
                  value={state.phoneNumber}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      phoneNumber: e.target.value,
                    }))
                  }
                  className="w-full outline-none text-base font-mono text-slate-900"
                />
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-10 mb-5">
              Choose the type of identification you have.
            </h2>

            <div className="space-y-5 mb-6">
              {(
                [
                  { val: 'smartid', label: 'SA Smart ID card' },
                  { val: 'idbook', label: 'SA green-coded ID book' },
                  { val: 'passport', label: 'Passport' },
                ] as const
              ).map((item) => (
                <label
                  key={item.val}
                  className="flex items-center gap-3.5 cursor-pointer"
                >
                  <input
                    type="radio"
                    name="idType"
                    checked={state.idType === item.val}
                    onChange={() =>
                      setState((prev) => ({ ...prev, idType: item.val }))
                    }
                    className="w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                  />
                  <span
                    className={`text-[17px] text-slate-900 ${state.idType === item.val ? 'font-bold' : ''}`}
                  >
                    {item.label}
                  </span>
                </label>
              ))}

              {state.idType && (
                <div className="ml-9 relative border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                  <label className="block text-xs font-medium text-slate-500 mb-0.5">
                    {state.idType === 'passport' ? 'Passport number' : 'ID number'}
                  </label>
                  <input
                    type={showIdNumber ? 'text' : 'password'}
                    value={state.idNumber}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, idNumber: e.target.value }))
                    }
                    className="w-full pr-8 outline-none text-base font-mono text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowIdNumber((p) => !p)}
                    aria-label="Toggle ID visibility"
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showIdNumber ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={state.privacy}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, privacy: e.target.checked }))
                  }
                  className="mt-0.5 w-[22px] h-[22px] accent-[#FFCB05] rounded cursor-pointer"
                />
                <span className="text-[15px] text-slate-900">
                  I agree to MTN&apos;s{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setShowPrivacyInfo((p) => !p);
                    }}
                    className="underline font-medium cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                </span>
              </label>
              {showPrivacyInfo && (
                <p className="ml-8 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  MTN collects identification and business registration details
                  strictly for RICA and Business Prepaid account verification in
                  accordance with POPIA.
                </p>
              )}
            </div>
          </section>
        )}

        {/* SCREEN 4b: VERIFY IDENTITY */}
        {currentScreen === 's-verify-method' && (
          <section>
            <MtnStepIndicator step={4} category="PERSONAL DETAILS" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-8 [text-wrap:balance]">
              How would you like to verify your identity?
            </h1>
            <div className="space-y-6">
              <label className="flex items-center gap-3.5 cursor-pointer">
                <input
                  type="radio"
                  name="verifyMethod"
                  checked={state.verifyMethod === 'photo'}
                  onChange={() =>
                    setState((prev) => ({ ...prev, verifyMethod: 'photo' }))
                  }
                  className="w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                />
                <span
                  className={`text-[17px] text-slate-900 ${state.verifyMethod === 'photo' ? 'font-bold' : ''}`}
                >
                  Take a photo of ID
                </span>
              </label>

              <label className="flex items-center gap-3.5 cursor-pointer">
                <input
                  type="radio"
                  name="verifyMethod"
                  checked={state.verifyMethod === 'upload'}
                  onChange={() =>
                    setState((prev) => ({ ...prev, verifyMethod: 'upload' }))
                  }
                  className="w-[22px] h-[22px] accent-[#FFCB05] cursor-pointer"
                />
                <span
                  className={`text-[17px] text-slate-900 ${state.verifyMethod === 'upload' ? 'font-bold' : ''}`}
                >
                  Upload a photo ID
                </span>
              </label>
            </div>
          </section>
        )}

        {/* SCREEN 4c: TAKE PHOTO WITH LIVE WEBCAM */}
        {currentScreen === 's-take-photo' && (
          <section>
            <MtnStepIndicator step={4} category="PERSONAL DETAILS" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-6 [text-wrap:balance]">
              Take a photo of your {docName}.
            </h1>
            <ul className="space-y-3 mb-7 text-sm sm:text-base text-slate-700">
              <li className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-slate-900 shrink-0" />
                <span>Make sure there is enough light.</span>
              </li>
              <li className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-slate-900 shrink-0" />
                <span>Remove any covers or sleeves.</span>
              </li>
              <li className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-slate-900 shrink-0" />
                <span>Take a clear photo of the {docPage}.</span>
              </li>
            </ul>

            <MtnWebcamCapture
              docLabel={`${docName} (${docPage})`}
              onCapture={(dataUrl, fileName) =>
                void handleWebcamCaptured(dataUrl, fileName)
              }
              onFallbackUpload={() => goTo('s-upload-id')}
            />
          </section>
        )}

        {/* SCREEN 4d: UPLOAD ID */}
        {currentScreen === 's-upload-id' && (
          <section>
            <MtnStepIndicator step={4} category="PERSONAL DETAILS" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-8 [text-wrap:balance]">
              Upload the{' '}
              {state.idType === 'passport'
                ? 'last page of your passport'
                : 'front of your ID'}
              .
            </h1>

            <div
              onClick={() => idFileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleIdFileSelect(e.dataTransfer.files[0]);
              }}
              className="bg-slate-100/80 hover:bg-slate-100 transition-colors border border-dashed border-slate-300 rounded-2xl p-9 text-center flex flex-col items-center gap-2.5 cursor-pointer mb-6"
            >
              <Upload className="w-9 h-9 text-slate-900" strokeWidth={1.8} />
              <div className="text-xs font-semibold text-slate-500">
                JPEG up to 5MB
              </div>
              <div className="text-[15px] font-semibold text-slate-900">
                Drag and drop file here
              </div>
              <div className="text-xs text-slate-500">or</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  idFileInputRef.current?.click();
                }}
                className="mt-1 px-5 py-2 text-sm font-bold bg-white border border-slate-900 text-slate-900 rounded-full hover:bg-slate-50 cursor-pointer"
              >
                Add file
              </button>
              <input
                ref={idFileInputRef}
                type="file"
                accept="image/jpeg,image/jpg"
                onChange={(e) => handleIdFileSelect(e.target.files?.[0])}
                className="hidden"
              />
            </div>

            {state.photoDataUrl && (
              <div className="text-center space-y-2">
                <img
                  src={state.photoDataUrl}
                  alt="Uploaded identification document"
                  className="max-h-72 mx-auto rounded-xl border-[3px] border-[#FFCB05] object-contain"
                />
                <p className="text-xs font-mono text-slate-500">
                  {state.idFileName}
                  {state.idDocumentId ? ` · Ref ${state.idDocumentId}` : ''}
                </p>
              </div>
            )}
          </section>
        )}

        {/* SCREEN 4e: REVIEW PHOTO */}
        {currentScreen === 's-review-photo' && (
          <section className="text-center pt-4">
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 mb-7">
              Review your photo.
            </h1>
            <div className="max-w-sm mx-auto mb-7 rounded-2xl border-[3px] border-[#FFCB05] overflow-hidden bg-slate-950">
              {state.photoDataUrl ? (
                <img
                  src={state.photoDataUrl}
                  alt="Captured or uploaded ID"
                  className="w-full h-auto block"
                />
              ) : (
                <div className="p-10 text-sm text-slate-400">
                  Photo uploaded ({state.idFileName})
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-4">
              <button
                type="button"
                onClick={() =>
                  goTo(
                    state.verifyMethod === 'photo'
                      ? 's-take-photo'
                      : 's-upload-id',
                  )
                }
                className="px-7 h-[50px] text-base font-bold bg-white border border-slate-900 text-slate-900 rounded-full hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {state.verifyMethod === 'photo' ? 'Retake photo' : 'Upload again'}
              </button>
              <button
                type="button"
                onClick={() => goTo('s-business')}
                className="px-7 h-[50px] text-base font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-full transition-colors cursor-pointer"
              >
                Save and continue
              </button>
            </div>
          </section>
        )}

        {/* SCREEN 5: BUSINESS DETAILS */}
        {currentScreen === 's-business' && (
          <section>
            <MtnStepIndicator step={5} category="BUSINESS DETAILS" />
            <h1 className="text-3xl sm:text-[38px] font-extrabold text-slate-900 leading-[1.16] tracking-tight mb-3">
              Business details.
            </h1>
            <p className="text-slate-500 text-base mb-8">
              Ensure you have a copy of your proof of employment on hand.
            </p>

            <div className="space-y-5">
              <div className="border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  Business name
                </label>
                <input
                  type="text"
                  value={state.businessName}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      businessName: e.target.value,
                    }))
                  }
                  className="w-full outline-none text-base text-slate-900"
                />
              </div>

              <div className="relative border border-slate-300 focus-within:border-slate-900 rounded-xl px-4 pt-3 pb-2 bg-white">
                <label className="block text-xs font-medium text-slate-500 mb-0.5">
                  MTN Business reference number
                </label>
                <input
                  type="text"
                  value={state.refNumber}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, refNumber: e.target.value }))
                  }
                  className="w-full pr-8 outline-none text-base font-mono text-slate-900"
                />
                <Info className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-10 mb-3">
              Upload your proof of employment.
            </h2>
            <p className="text-sm text-slate-500 mb-5 leading-relaxed">
              E.g. Proof of affiliation to the business; Confirmation letter from
              Business Owner, Bank Statement, Payslip, or Affidavit.
            </p>

            <div
              onClick={() => empFileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleEmploymentFileSelect(e.dataTransfer.files[0]);
              }}
              className="bg-slate-100/80 hover:bg-slate-100 transition-colors border border-dashed border-slate-300 rounded-2xl p-9 text-center flex flex-col items-center gap-2.5 cursor-pointer mb-4"
            >
              <Upload className="w-9 h-9 text-slate-900" strokeWidth={1.8} />
              <div className="text-xs font-semibold text-slate-500">
                PDF or JPEG up to 5MB
              </div>
              <div className="text-[15px] font-semibold text-slate-900">
                Drag and drop file here
              </div>
              <div className="text-xs text-slate-500">or</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  empFileInputRef.current?.click();
                }}
                className="mt-1 px-5 py-2 text-sm font-bold bg-white border border-slate-900 text-slate-900 rounded-full hover:bg-slate-50 cursor-pointer"
              >
                Add file
              </button>
              <input
                ref={empFileInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) =>
                  void handleEmploymentFileSelect(e.target.files?.[0])
                }
                className="hidden"
              />
            </div>

            {state.employmentFileName && (
              <div className="flex items-center gap-2 text-sm text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {state.employmentFileName}
                  {state.employmentDocId ? ` · Ref ${state.employmentDocId}` : ''}
                </span>
              </div>
            )}
          </section>
        )}

        {/* SUCCESS SCREEN */}
        {currentScreen === 's-success' && (
          <section className="text-center py-8">
            <div className="w-[72px] h-[72px] rounded-full bg-[#FFCB05] inline-flex items-center justify-center mb-5">
              <CheckCircle2 className="w-9 h-9 text-[#1A1A1A]" strokeWidth={2.5} />
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 mb-3">
              Registration submitted
            </h1>
            <p className="text-slate-600 text-base max-w-md mx-auto">
              Your Business Prepaid onboarding request has been received. A
              confirmation has been sent to{' '}
              <span className="font-medium text-slate-900">
                {state.personalEmail || state.email || 'the email address provided'}
              </span>
              .
            </p>
            <p className="mt-4 text-sm font-mono tabular-nums text-emerald-700 font-semibold">
              Reference: {state.applicationRef}
            </p>

            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-6 py-3 text-sm font-bold bg-white border border-slate-900 text-slate-900 rounded-full hover:bg-slate-50 cursor-pointer"
              >
                View Applications
              </button>
              <button
                type="button"
                onClick={onResetSession}
                className="px-6 py-3 text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-full cursor-pointer"
              >
                Start another registration
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Fixed Bottom CTA Bar */}
      {!hideFooter && (
        <footer className="fixed left-0 right-0 bottom-0 bg-white border-t border-slate-200 px-6 py-3.5 z-10">
          <div className="max-w-[680px] mx-auto flex items-center justify-between gap-4">
            <button
              type="button"
              disabled={continueDisabled || Boolean(busyLabel)}
              onClick={() => void handleContinue()}
              className="w-full sm:w-auto sm:min-w-[200px] h-[50px] px-8 rounded-full font-bold text-base text-[#1A1A1A] bg-[#FFCB05] hover:bg-[#F5B700] disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {busyLabel ?? continueLabel}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
