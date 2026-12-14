import { CEREBUS_DEALER_CODE, type OnboardingState } from '../types/mtnOnboarding';

const SOURCE_IDENTIFIER = 'EBU_ONLINE_PORTAL';

export function formatMsisdn(raw: string): string {
  const d = (raw || '').replace(/\D/g, '');
  if (d.startsWith('27')) return d;
  if (d.startsWith('0')) return `27${d.slice(1)}`;
  if (d.length === 9) return `27${d}`;
  return d;
}

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at);
  const visible = local.length <= 2 ? local : local.slice(-2);
  return `${'•'.repeat(Math.max(3, local.length - 2))}${visible}${domain}`;
}

export function maskPhone(raw: string): string {
  const d = (raw || '').replace(/\D/g, '');
  const last4 = d.length >= 4 ? d.slice(-4) : d.padStart(4, '0');
  return `••• ••• ${last4}`;
}

export function getActiveAgentNumber(state: OnboardingState): string {
  return (state.agentType === 'internal' ? state.oracleNumber : state.agentNumber).trim();
}

function expiryHHMM(): string {
  const d = new Date(Date.now() + 300 * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export async function checkGatewayHealth(): Promise<{ ok: boolean; live: boolean }> {
  try {
    const res = await fetch('/api/mtn/health');
    if (!res.ok) return { ok: false, live: false };
    const json = (await res.json()) as { ok?: boolean; live?: boolean };
    return { ok: Boolean(json.ok), live: Boolean(json.live) };
  } catch {
    return { ok: false, live: false };
  }
}

export async function authenticateAgent(agentNumber: string): Promise<{
  ok: boolean;
  live: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/mtn/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentNumber }),
    });
    const json = (await res.json()) as { ok?: boolean; live?: boolean; error?: string };
    return {
      ok: res.ok && Boolean(json.ok),
      live: Boolean(json.live),
      error: json.error,
    };
  } catch {
    return { ok: false, live: false, error: 'Proxy unavailable' };
  }
}

export async function sendOtpRequest(
  state: OnboardingState,
  isResend: boolean,
): Promise<{
  ok: boolean;
  live: boolean;
  otp?: string;
  notificationIdentifier?: string;
  channel?: string;
}> {
  const channel = state.otpChannel === 'SMS' ? 'SMS' : 'EMAIL';
  const ident =
    channel === 'SMS'
      ? formatMsisdn(state.phoneNumber || '0831231476')
      : state.email;

  const payload = {
    agentNumber: getActiveAgentNumber(state),
    transactionId: state.id,
    sourceIdentifier: SOURCE_IDENTIFIER,
    notificationType: channel,
    notificationIdentifier: ident,
    pinLength: 4,
    otpKey: state.otpKey,
    timeToLive: 300,
    messageDetails: {
      messageId: 'OTP_NOTIF',
      processId: 'OTP_GEN',
      attributes: {
        attributeList: { name: 'OTP_EXP', value: expiryHHMM() },
      },
    },
  };

  try {
    const res = await fetch(isResend ? '/api/mtn/resend-otp' : '/api/mtn/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { live?: boolean; otp?: string; notificationIdentifier?: string; channel?: string };
    };
    return {
      ok: res.ok && Boolean(json.ok),
      live: Boolean(json.data?.live),
      otp: json.data?.otp,
      notificationIdentifier: json.data?.notificationIdentifier,
      channel: json.data?.channel,
    };
  } catch {
    return { ok: false, live: false };
  }
}

export async function validateOtpRequest(state: OnboardingState): Promise<{
  ok: boolean;
  live: boolean;
  validated: boolean;
}> {
  try {
    const res = await fetch('/api/mtn/validate-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentNumber: getActiveAgentNumber(state),
        transactionId: state.id,
        sourceIdentifier: SOURCE_IDENTIFIER,
        otpKey: state.otpKey,
        otpReceived: state.otp.join(''),
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { live?: boolean; validated?: boolean; statusCode?: number };
    };
    const validated = Boolean(json.data?.validated ?? json.data?.statusCode === 0);
    return {
      ok: res.ok && Boolean(json.ok),
      live: Boolean(json.data?.live),
      validated,
    };
  } catch {
    return { ok: false, live: false, validated: false };
  }
}

export async function uploadDocumentRequest(
  state: OnboardingState,
  docType: string,
  fileName: string,
): Promise<{ ok: boolean; live: boolean; documentId?: string }> {
  try {
    const res = await fetch('/api/mtn/document-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentNumber: getActiveAgentNumber(state),
        transactionId: state.id,
        sourceIdentifier: SOURCE_IDENTIFIER,
        routingIdentifier: 'MOBILE',
        documentDetails: {
          docType,
          fileName,
          documentId: '',
        },
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { live?: boolean; documentId?: string };
    };
    return {
      ok: res.ok && Boolean(json.ok),
      live: Boolean(json.data?.live),
      documentId: json.data?.documentId,
    };
  } catch {
    return { ok: false, live: false };
  }
}

export async function submitUserApplicationRequest(state: OnboardingState): Promise<{
  ok: boolean;
  live: boolean;
  applicationReferenceId?: string;
}> {
  const dealerCode = CEREBUS_DEALER_CODE;
  const adminEmail = state.personalEmail || state.email || 'agent@mtn.co.za';
  const requestType = state.simType === 'business' ? 'New' : 'Migrate';
  const orderType =
    state.simType === 'business'
      ? state.roleType === 'owner'
        ? 'BusinessProfile'
        : 'ContactProfile'
      : state.roleType === 'owner'
        ? 'EmployerMigrate'
        : 'EmployeeMigrate';

  const idTypeMap: Record<string, string> = {
    smartid: 'smartID',
    idbook: 'bookID',
    passport: 'passportID',
  };

  const payload = {
    agentNumber: getActiveAgentNumber(state),
    transactionId: state.id,
    sourceSystem: 'Online',
    siteId: SOURCE_IDENTIFIER,
    userDetails: {
      dealerCode,
      adminEmailAddress: adminEmail,
      requestType,
      orderType,
      customerProfileData: [
        {
          ebuPrepaidCustomerDetail: {
            customerName: state.firstName,
            customerSurname: state.surname,
            customerContactNumber: formatMsisdn(state.phoneNumber || '0831231476'),
            customerEmailAddress: state.personalEmail || state.email,
            channelName: state.agentType === 'internal' ? 'internalAgent' : 'externalAgent',
            brcAgentNumber: state.agentType === 'internal' ? state.oracleNumber : '',
            informalAgentNumber: state.agentType === 'external' ? state.agentNumber : '',
            workTitle: state.roleType === 'owner' ? 'Business Owner' : 'Employee',
            businessName: state.businessName,
            idType: idTypeMap[state.idType] || 'smartID',
            idNumber: state.idNumber,
            businessReferenceNumber: state.refNumber,
            isCustomerLinkToPrimary: true,
            accountIdentifier: '',
            businessValidationDocumentId: state.employmentDocId || '',
            customerIdDocumentId: state.idDocumentId || '',
            customerSmartIdFrontDocId: state.idDocumentId || '',
            customerSmartIdBackDocId: '',
            businessSupportingDocumentId: state.employmentDocId || state.employmentFileName,
            auditFindingScore: '',
            auditIdDocument: '',
            termsAndConditions: state.privacy,
          },
          additionalInfo: [{ name: '', value: '' }],
        },
      ],
    },
  };

  try {
    const res = await fetch('/api/mtn/user-application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { live?: boolean; statusCode?: number; applicationReferenceId?: string };
    };
    return {
      ok: res.ok && Boolean(json.ok) && json.data?.statusCode === 0,
      live: Boolean(json.data?.live),
      applicationReferenceId: json.data?.applicationReferenceId,
    };
  } catch {
    return { ok: false, live: false };
  }
}
