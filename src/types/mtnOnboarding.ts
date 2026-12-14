export const CEREBUS_DEALER_CODE = '1251511' as const;

export type ScreenId =
  | 's-agent'
  | 's-sim'
  | 's-otp'
  | 's-role'
  | 's-personal'
  | 's-verify-method'
  | 's-take-photo'
  | 's-upload-id'
  | 's-review-photo'
  | 's-business'
  | 's-success';

export type AgentType = '' | 'internal' | 'external';
export type SimType = '' | 'business' | 'personal';
export type RoleType = '' | 'owner' | 'employee';
export type IdType = '' | 'smartid' | 'idbook' | 'passport';
export type VerifyMethod = '' | 'photo' | 'upload';
export type OtpChannel = 'eMail' | 'SMS';
export type ApplicationStatus = 'draft' | 'submitted';
export type GatewayMode = 'live' | 'demo' | 'offline';

export interface MtnAgentSessionInfo {
  agentCode: string;
  dailySessionId: string;
  dealerCode: typeof CEREBUS_DEALER_CODE;
  gatewayMode: GatewayMode;
  signedUpAt: string;
  cerebusAgentId?: string;
  cerebusTeamLeader?: string;
  geographicArea?: string;
  agentName?: string;
  agentEmail?: string;
  photoThumbUrl?: string;
  photoDocId?: string;
  photoDocName?: string;
  complianceStatus?: string;
  cerebusVerified?: boolean;
}

export interface OnboardingState {
  id: string;
  dailySessionId: string;
  cerebusAgentId: string;
  cerebusAgentCode: string;
  cerebusTeamLeader: string;
  agentType: AgentType;
  oracleNumber: string;
  internalDealerCode: string;
  agentNumber: string;
  externalDealerCode: string;
  simType: SimType;
  email: string;
  otpChannel: OtpChannel;
  otpTarget: string;
  otp: [string, string, string, string];
  otpKey: string;
  otpVerified: boolean;
  roleType: RoleType;
  firstName: string;
  surname: string;
  personalEmail: string;
  phoneNumber: string;
  idType: IdType;
  idNumber: string;
  privacy: boolean;
  verifyMethod: VerifyMethod;
  /** Client-memory preview only — never persisted to Firestore */
  photoDataUrl: string;
  idDocumentId: string;
  idFileName: string;
  employmentDocId: string;
  employmentFileName: string;
  businessName: string;
  refNumber: string;
  applicationRef: string;
  gatewayMode: GatewayMode;
  status: ApplicationStatus;
  currentStep: ScreenId;
}

export interface PersistedMtnApplication {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  cerebusAgentId: string;
  cerebusAgentCode: string;
  cerebusTeamLeader: string;
  status: ApplicationStatus;
  currentStep: ScreenId;
  dailySessionId: string;
  agentType: AgentType;
  oracleNumber: string;
  internalDealerCode: string;
  agentNumber: string;
  externalDealerCode: string;
  simType: SimType;
  email: string;
  otpChannel: OtpChannel;
  otpVerified: boolean;
  roleType: RoleType;
  firstName: string;
  surname: string;
  personalEmail: string;
  phoneNumber: string;
  idType: IdType;
  idNumber: string;
  privacy: boolean;
  verifyMethod: VerifyMethod;
  idDocumentId: string;
  idFileName: string;
  employmentDocId: string;
  employmentFileName: string;
  businessName: string;
  refNumber: string;
  applicationRef: string;
  gatewayMode: GatewayMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const DAILY_SESSION_STORAGE_KEY = 'mtn_ebu_daily_session_v1';

export function getDailySessionId(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const dateStamp = `${yyyy}${mm}${dd}`;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DAILY_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { date?: string; sessionId?: string };
        if (
          parsed.date === dateStamp &&
          typeof parsed.sessionId === 'string' &&
          parsed.sessionId.length > 0
        ) {
          return parsed.sessionId;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  let randomHex = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .toUpperCase()
    .padStart(6, '0');

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    randomHex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join('');
  }

  const sessionId = `SES-${dateStamp}-${randomHex}`;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        DAILY_SESSION_STORAGE_KEY,
        JSON.stringify({ date: dateStamp, sessionId }),
      );
    } catch {
      // Ignore storage write errors
    }
  }

  return sessionId;
}

export function generateTransactionId(): string {
  const t = Date.now();
  const rnd = Math.floor(Math.random() * 1_000_000)
    .toString()
    .padStart(6, '0')
    .slice(0, 6);
  return `EBU-Prepaid-PD${t}${rnd}`;
}

export function generateOtpKey(): string {
  return Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .toUpperCase()
    .padStart(8, '0');
}

export function createEmptyOnboardingState(
  session?: MtnAgentSessionInfo | null,
): OnboardingState {
  const dailySessionId = session?.dailySessionId || getDailySessionId();
  const agentCode = session?.agentCode ?? '';
  const isSixDigitNumeric = /^\d{6}$/.test(agentCode);

  return {
    id: generateTransactionId(),
    dailySessionId,
    cerebusAgentId: session?.cerebusAgentId ?? '',
    cerebusAgentCode: agentCode,
    cerebusTeamLeader: session?.cerebusTeamLeader ?? '',
    agentType: agentCode ? (isSixDigitNumeric ? 'internal' : 'external') : '',
    oracleNumber: isSixDigitNumeric ? agentCode : '',
    internalDealerCode: CEREBUS_DEALER_CODE,
    agentNumber: agentCode && !isSixDigitNumeric ? agentCode : '',
    externalDealerCode: CEREBUS_DEALER_CODE,
    simType: '',
    email: '',
    otpChannel: 'eMail',
    otpTarget: '',
    otp: ['', '', '', ''],
    otpKey: '',
    otpVerified: false,
    roleType: '',
    firstName: '',
    surname: '',
    personalEmail: '',
    phoneNumber: '',
    idType: '',
    idNumber: '',
    privacy: false,
    verifyMethod: '',
    photoDataUrl: '',
    idDocumentId: '',
    idFileName: '',
    employmentDocId: '',
    employmentFileName: '',
    businessName: '',
    refNumber: '',
    applicationRef: '',
    gatewayMode: session?.gatewayMode ?? 'demo',
    status: 'draft',
    currentStep: agentCode ? 's-sim' : 's-agent',
  };
}
