import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { isAdminOrSuper, type UserAccount } from '../types';
import {
  CEREBUS_DEALER_CODE,
  getDailySessionId,
  type ApplicationStatus,
  type OnboardingState,
  type PersistedMtnApplication,
} from '../types/mtnOnboarding';

const COLLECTION = 'mtn_applications';

function sanitizeStr(val: string | undefined, max: number): string {
  return (val ?? '').slice(0, max);
}

function buildUpdatePayload(
  state: OnboardingState,
  status: ApplicationStatus,
  actor?: UserAccount | null,
) {
  const resolvedAgentCode = sanitizeStr(
    state.cerebusAgentCode || state.oracleNumber || state.agentNumber,
    40,
  );
  const resolvedTeamLeader = sanitizeStr(
    state.cerebusTeamLeader || actor?.teamLeaderName || '',
    120,
  );

  return {
    status,
    currentStep: state.currentStep,
    gatewayMode: state.gatewayMode,
    applicationRef: sanitizeStr(state.applicationRef, 120),
    cerebusAgentId: sanitizeStr(state.cerebusAgentId || actor?.linkedAgentId || '', 128),
    cerebusAgentCode: resolvedAgentCode,
    cerebusTeamLeader: resolvedTeamLeader,
    agentDetails: {
      agentType: state.agentType,
      dailySessionId: sanitizeStr(state.dailySessionId || getDailySessionId(), 40),
      oracleNumber: sanitizeStr(state.oracleNumber, 12),
      internalDealerCode: CEREBUS_DEALER_CODE,
      agentNumber: sanitizeStr(state.agentNumber, 24),
      externalDealerCode: CEREBUS_DEALER_CODE,
    },
    simDetails: {
      simType: state.simType,
      email: sanitizeStr(state.email, 200),
      otpChannel: state.otpChannel,
      otpVerified: Boolean(state.otpVerified),
      roleType: state.roleType,
    },
    customerDetails: {
      firstName: sanitizeStr(state.firstName, 100),
      surname: sanitizeStr(state.surname, 100),
      personalEmail: sanitizeStr(state.personalEmail, 200),
      phoneNumber: sanitizeStr(state.phoneNumber, 30),
      idType: state.idType,
      idNumber: sanitizeStr(state.idNumber, 40),
      privacy: Boolean(state.privacy),
      verifyMethod: state.verifyMethod,
    },
    businessDetails: {
      businessName: sanitizeStr(state.businessName, 150),
      refNumber: sanitizeStr(state.refNumber, 80),
    },
    documents: {
      idDocumentId: sanitizeStr(state.idDocumentId, 120),
      idFileName: sanitizeStr(state.idFileName, 200),
      employmentDocId: sanitizeStr(state.employmentDocId, 120),
      employmentFileName: sanitizeStr(state.employmentFileName, 200),
    },
    updatedAt: serverTimestamp(),
  };
}

export async function saveMtnApplicationRecord(
  state: OnboardingState,
  status: ApplicationStatus,
  actor?: UserAccount | null,
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Authentication required to save onboarding records.');
  }
  const docRef = doc(db, COLLECTION, state.id);
  const path = `${COLLECTION}/${state.id}`;
  try {
    const existing = await getDoc(docRef);
    const updateBody = buildUpdatePayload(state, status, actor);
    if (existing.exists()) {
      await updateDoc(docRef, updateBody);
    } else {
      await setDoc(docRef, {
        id: state.id,
        ownerUid: fbUser.uid,
        ownerEmail: sanitizeStr(
          fbUser.email || actor?.email || state.email || state.personalEmail || '',
          200,
        ),
        ...updateBody,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listMtnApplications(
  actor: UserAccount,
): Promise<PersistedMtnApplication[]> {
  const fbUser = auth.currentUser;
  if (!fbUser) return [];
  try {
    const colRef = collection(db, COLLECTION);
    const q = isAdminOrSuper(actor.role)
      ? query(colRef, limit(100))
      : actor.role === 'team_leader'
        ? query(
            colRef,
            where(
              'cerebusTeamLeader',
              '==',
              actor.teamLeaderName || '__unassigned__',
            ),
            limit(100),
          )
        : query(colRef, where('ownerUid', '==', fbUser.uid), limit(50));

    const snap = await getDocs(q);
    const records: PersistedMtnApplication[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const agent = (data.agentDetails as Record<string, unknown>) ?? {};
      const sim = (data.simDetails as Record<string, unknown>) ?? {};
      const customer = (data.customerDetails as Record<string, unknown>) ?? {};
      const business = (data.businessDetails as Record<string, unknown>) ?? {};
      const docs = (data.documents as Record<string, unknown>) ?? {};

      return {
        id: String(data.id ?? d.id),
        ownerUid: String(data.ownerUid ?? ''),
        ownerEmail: String(data.ownerEmail ?? ''),
        cerebusAgentId: String(data.cerebusAgentId ?? ''),
        cerebusAgentCode: String(data.cerebusAgentCode ?? ''),
        cerebusTeamLeader: String(data.cerebusTeamLeader ?? ''),
        status: data.status === 'submitted' ? 'submitted' : 'draft',
        currentStep: (data.currentStep as PersistedMtnApplication['currentStep']) ?? 's-agent',
        gatewayMode: (data.gatewayMode as PersistedMtnApplication['gatewayMode']) ?? 'demo',
        applicationRef: String(data.applicationRef ?? ''),
        agentType: (agent.agentType as PersistedMtnApplication['agentType']) ?? '',
        dailySessionId: String(agent.dailySessionId ?? getDailySessionId()),
        oracleNumber: String(agent.oracleNumber ?? ''),
        internalDealerCode: CEREBUS_DEALER_CODE,
        agentNumber: String(agent.agentNumber ?? ''),
        externalDealerCode: CEREBUS_DEALER_CODE,
        simType: (sim.simType as PersistedMtnApplication['simType']) ?? '',
        email: String(sim.email ?? ''),
        otpChannel: sim.otpChannel === 'SMS' ? 'SMS' : 'eMail',
        otpVerified: Boolean(sim.otpVerified),
        roleType: (sim.roleType as PersistedMtnApplication['roleType']) ?? '',
        firstName: String(customer.firstName ?? ''),
        surname: String(customer.surname ?? ''),
        personalEmail: String(customer.personalEmail ?? ''),
        phoneNumber: String(customer.phoneNumber ?? ''),
        idType: (customer.idType as PersistedMtnApplication['idType']) ?? '',
        idNumber: String(customer.idNumber ?? ''),
        privacy: Boolean(customer.privacy),
        verifyMethod: (customer.verifyMethod as PersistedMtnApplication['verifyMethod']) ?? '',
        idDocumentId: String(docs.idDocumentId ?? ''),
        idFileName: String(docs.idFileName ?? ''),
        employmentDocId: String(docs.employmentDocId ?? ''),
        employmentFileName: String(docs.employmentFileName ?? ''),
        businessName: String(business.businessName ?? ''),
        refNumber: String(business.refNumber ?? ''),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });

    records.sort((a, b) => toEpochMs(b.updatedAt) - toEpochMs(a.updatedAt));
    return records;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION);
  }
}

export async function deleteMtnDraftApplication(applicationId: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Authentication required to delete a draft.');
  }
  try {
    await deleteDoc(doc(db, COLLECTION, applicationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION}/${applicationId}`);
  }
}

export function hydrateOnboardingState(app: PersistedMtnApplication): OnboardingState {
  return {
    id: app.id,
    dailySessionId: app.dailySessionId || getDailySessionId(),
    cerebusAgentId: app.cerebusAgentId || '',
    cerebusAgentCode: app.cerebusAgentCode || '',
    cerebusTeamLeader: app.cerebusTeamLeader || '',
    agentType: app.agentType,
    oracleNumber: app.oracleNumber,
    internalDealerCode: CEREBUS_DEALER_CODE,
    agentNumber: app.agentNumber,
    externalDealerCode: CEREBUS_DEALER_CODE,
    simType: app.simType,
    email: app.email,
    otpChannel: app.otpChannel,
    otpTarget: app.simType === 'business' ? app.email : app.phoneNumber,
    otp: ['', '', '', ''],
    otpKey: '',
    otpVerified: app.otpVerified,
    roleType: app.roleType,
    firstName: app.firstName,
    surname: app.surname,
    personalEmail: app.personalEmail,
    phoneNumber: app.phoneNumber,
    idType: app.idType,
    idNumber: app.idNumber,
    privacy: app.privacy,
    verifyMethod: app.verifyMethod,
    photoDataUrl: '',
    idDocumentId: app.idDocumentId,
    idFileName: app.idFileName,
    employmentDocId: app.employmentDocId,
    employmentFileName: app.employmentFileName,
    businessName: app.businessName,
    refNumber: app.refNumber,
    applicationRef: app.applicationRef,
    gatewayMode: app.gatewayMode,
    status: app.status,
    currentStep: app.currentStep,
  };
}

export function toEpochMs(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

export function formatMtnTimestamp(ts: unknown): string {
  const ms = toEpochMs(ts);
  if (!ms) return 'Just now';
  return new Intl.DateTimeFormat('en-ZA', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}
