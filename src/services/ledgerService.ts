import { deleteApp, FirebaseApp, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  initializeAuth,
  inMemoryPersistence,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  createFirestoreClient,
  db,
  ensureFirestoreOnline,
  handleFirestoreError,
  isTransientFirestoreError,
  OperationType,
} from '../firebase';
import {
  AccountType,
  ActionKind,
  AGENT_LOGIN_DOMAIN,
  AgentDocument,
  AgentRecord,
  AgentStatus,
  ADMIN_ACTIVATION_EMAILS,
  AuditActionType,
  AuditChangeItem,
  BOOTSTRAPPED_ADMIN_EMAIL,
  ChangeRequestCategory,
  ChangeRequestRecord,
  CreateAgentResult,
  DocCategory,
  FIELD_LIMITS,
  GenderOption,
  GeneratedAgentCredentials,
  HatSize,
  IdDocumentType,
  isAdminOrSuper,
  isPrimarySuperUserAccount,
  isSuperUser,
  MonthlyConfirmation,
  ProcessedProfilePhoto,
  ProcessedUploadFile,
  SignupDetailsRecord,
  SignupInvite,
  SignupSource,
  TShirtSize,
  TShirtStyle,
  UserAccount,
  UserAccountStatus,
  UserRole,
  VerificationStatus,
  YesNo,
} from '../types';
import {
  buildFieldDiffs,
  getAgentFullName,
  getCutoffDateString,
  getCutoffStatus,
} from '../utils/cycleUtils';

function sanitizeStr(val: string | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '_');
}

export const PERSONAL_FIELD_LABELS: Record<string, string> = {
  emailAddress: 'Email Address',
  cerebusAgentCode: 'Skhokho agent code',
  geographicArea: 'Sales area',
  cerebusTeamLeader: 'Cerebus team leader',
  momoAgent: 'MoMo agent',
  firstName: 'First name',
  middleNames: 'Middle names',
  surname: 'Surname',
  informalName: 'Informal name',
  countryOfBirth: 'Country of birth',
  countryCode: 'Country code',
  nationality: 'Nationality',
  idDocumentType: 'ID document type',
  passportExpiryDate: 'ID document expire date',
  idPassportNumber: 'ID document number',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
  isDisabled: 'Disabled',
  disabilityType: 'Disability type',
  residentialAddress: 'Residential address',
  streetNumber: 'Street number',
  streetName: 'Street name',
  suburb: 'Suburb',
  townCity: 'Town/city',
  postalCode: 'Postal code',
  province: 'Province',
  cellphoneNumber: 'Cellphone number',
  whatsappNumber: 'WhatsApp number',
  email: 'Email',
  nextOfKinName: 'Next of kin name',
  nextOfKinContactNumber: 'Next of Kin contact number',
  nextOfKinRelationship: 'Next of Kin relationship',
  tShirtStyle: 'T-shirt style',
  tShirtSize: 'T-shirt size',
  hatSize: 'Hat size',
  yourComments: 'Your comments',
  status: 'Agent status',
};

export const BANKING_FIELD_LABELS: Record<string, string> = {
  bankNameAndCode: 'Bank name and code',
  accountHolderName: 'Account holder name',
  accountType: 'Account type',
  accountNumber: 'Account number',
};

async function getDocWithOfflineRecovery(
  docRef: ReturnType<typeof doc>,
) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await getDoc(docRef);
    } catch (err) {
      lastError = err;
      if (!isTransientFirestoreError(err)) {
        throw err;
      }
      await ensureFirestoreOnline(db);
      if (attempt < 2) {
        await new Promise((resolve) =>
          setTimeout(resolve, 600 * (attempt + 1)),
        );
      }
    }
  }

  try {
    const cachedSnap = await getDocFromCache(docRef);
    if (cachedSnap.exists()) {
      return cachedSnap;
    }
  } catch {
    // No cached document available
  }

  throw lastError;
}

export async function ensureUserProfile(
  firebaseUser: User,
): Promise<UserAccount> {
  const uid = firebaseUser.uid;
  const email = sanitizeStr(
    (firebaseUser.email || '').toLowerCase(),
    FIELD_LIMITS.email,
  );
  const displayName = sanitizeStr(
    firebaseUser.displayName || email.split('@')[0] || 'Cerebus User',
    120,
  );
  const userRef = doc(db, 'users', uid);

  let account: UserAccount;
  try {
    const snap = await getDocWithOfflineRecovery(userRef);
    if (snap.exists()) {
      account = snap.data() as UserAccount;
      const profileUpdates: Record<string, unknown> = {
        hasSignedIn: true,
        lastSignInAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!account.firstSignInAt) {
        profileUpdates.firstSignInAt = serverTimestamp();
      }
      if (
        ADMIN_ACTIVATION_EMAILS.includes(email) &&
        account.role !== 'super_user'
      ) {
        profileUpdates.role = 'super_user';
        account = { ...account, role: 'super_user' };
      }
      try {
        await updateDoc(userRef, profileUpdates);
      } catch (updateErr) {
        if (!isTransientFirestoreError(updateErr)) {
          throw updateErr;
        }
      }
      account = { ...account, hasSignedIn: true };
    } else {
      const initialRole: UserRole =
        ADMIN_ACTIVATION_EMAILS.includes(email)
          ? 'super_user'
          : 'agent';
      const newProfile = {
        uid,
        email,
        displayName,
        role: initialRole,
        teamLeaderName: '',
        linkedAgentId: '',
        accountStatus: 'active',
        hasSignedIn: true,
        firstSignInAt: serverTimestamp(),
        lastSignInAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await ensureFirestoreOnline(db);
      await setDoc(userRef, newProfile);
      account = newProfile as unknown as UserAccount;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  // Attempt to auto-link an existing agent record by email if verified and not linked yet
  if (
    firebaseUser.emailVerified &&
    account.role === 'agent' &&
    !account.linkedAgentId &&
    email
  ) {
    try {
      const q = query(
        collection(db, 'agents'),
        where('emailAddress', '==', email),
        limit(1),
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const agentDoc = snap.docs[0];
        const agentData = agentDoc.data() as AgentRecord;
        const batch = writeBatch(db);
        if (agentData.ownerUid !== uid) {
          batch.update(doc(db, 'agents', agentData.agentId), {
            ownerUid: uid,
            updatedAt: serverTimestamp(),
          });
        }
        batch.update(userRef, {
          linkedAgentId: agentData.agentId,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        account = { ...account, linkedAgentId: agentData.agentId };
      }
    } catch {
      // Non-fatal if no matching record exists
    }
  }

  return account;
}

export interface AgentFormInput {
  username?: string;
  emailAddress: string;
  cerebusAgentCode: string;
  geographicArea: string;
  cerebusTeamLeader: string;
  momoAgent: YesNo;
  firstName: string;
  middleNames: string;
  surname: string;
  informalName: string;
  nationality?: string;
  countryOfBirth: string;
  countryCode: string;
  idDocumentType: IdDocumentType;
  passportExpiryDate: string;
  idPassportNumber: string;
  dateOfBirth: string;
  gender: GenderOption;
  isDisabled: YesNo;
  disabilityType: string;
  residentialAddress: string;
  streetNumber: string;
  streetName: string;
  suburb: string;
  townCity: string;
  postalCode: string;
  province: string;
  cellphoneNumber: string;
  whatsappNumber: string;
  email: string;
  nextOfKinName: string;
  nextOfKinContactNumber: string;
  nextOfKinRelationship: string;
  tShirtStyle: TShirtStyle;
  tShirtSize: TShirtSize;
  hatSize: HatSize;
  yourComments: string;
  bankNameAndCode: string;
  accountHolderName: string;
  accountType: AccountType;
  accountNumber: string;
  status: AgentStatus;
  cycleMonth: string;
  bankFile?: ProcessedUploadFile | null;
  idFile?: ProcessedUploadFile | null;
  contractFile?: ProcessedUploadFile | null;
  photoFile?: ProcessedProfilePhoto | null;
  contractTermsAcceptedAt?: string;
}

function randomInt(maxExclusive: number): number {
  const arr = new Uint32Array(1);
  window.crypto.getRandomValues(arr);
  return arr[0] % maxExclusive;
}

function generateTempPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
    symbols[randomInt(symbols.length)],
  ];
  for (let i = chars.length; i < length; i++) {
    chars.push(all[randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function buildAgentLoginUsername(agentCode: string, suffix?: string): string {
  const base =
    agentCode
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 32) || 'agent';
  return suffix ? `${base}-${suffix}` : base;
}

interface ProvisionedAgentSession {
  secondaryApp: FirebaseApp;
  secondaryAuth: Auth;
  secondaryDb: Firestore;
  user: User;
  credentials: GeneratedAgentCredentials;
}

function normalizePreferredUsername(raw?: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 32);
}

async function provisionAgentAuthAccount(
  agentCode: string,
  fullName: string,
  preferredUsername?: string,
): Promise<ProvisionedAgentSession> {
  const appName = `provision_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });

  const tempPassword = generateTempPassword(12);
  let createdUser: User | null = null;
  let loginUsername = '';
  let authEmail = '';

  const customUsername = normalizePreferredUsername(preferredUsername);

  try {
    if (customUsername) {
      if (customUsername.length < 3) {
        throw new Error(
          'Username must be at least 3 characters (letters, numbers, dots, underscores, or hyphens).',
        );
      }
      loginUsername = customUsername;
      authEmail = `${loginUsername}@${AGENT_LOGIN_DOMAIN}`;
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          authEmail,
          tempPassword,
        );
        createdUser = cred.user;
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        if (code === 'auth/email-already-in-use') {
          throw new Error(
            `Username "${loginUsername}" is already taken. Please choose a different username.`,
          );
        }
        if (code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method) to generate agent logins.',
          );
        }
        throw err;
      }
    } else {
      for (let attempt = 0; attempt < 4; attempt++) {
        const suffix =
          attempt === 0
            ? undefined
            : Math.random().toString(36).slice(2, 6);
        loginUsername = buildAgentLoginUsername(agentCode, suffix);
        authEmail = `${loginUsername}@${AGENT_LOGIN_DOMAIN}`;
        try {
          const cred = await createUserWithEmailAndPassword(
            secondaryAuth,
            authEmail,
            tempPassword,
          );
          createdUser = cred.user;
          break;
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          if (code === 'auth/email-already-in-use' && attempt < 3) {
            continue;
          }
          if (code === 'auth/operation-not-allowed') {
            throw new Error(
              'Email/Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method) to generate agent logins.',
            );
          }
          throw err;
        }
      }
    }

    if (!createdUser) {
      throw new Error('Could not generate a unique agent login username.');
    }

    await updateProfile(createdUser, {
      displayName: sanitizeStr(fullName, 120),
    }).catch(() => {});

    await createdUser.getIdToken(true);
    await secondaryAuth.authStateReady();
    const secondaryDb = createFirestoreClient(secondaryApp);

    return {
      secondaryApp,
      secondaryAuth,
      secondaryDb,
      user: createdUser,
      credentials: {
        loginUsername,
        authEmail,
        tempPassword,
      },
    };
  } catch (err) {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
    throw err;
  }
}

export function normalizeIdentityParts(
  idPassportNumber: string,
  firstName: string,
  surname: string,
): { cleanId: string; cleanFirst: string; cleanSurname: string } {
  return {
    cleanId: (idPassportNumber || '').trim().toUpperCase().replace(/\s+/g, ''),
    cleanFirst: (firstName || '').trim().toLowerCase().replace(/\s+/g, ' '),
    cleanSurname: (surname || '').trim().toLowerCase().replace(/\s+/g, ' '),
  };
}

export async function computeIdentityKey(
  idPassportNumber: string,
  firstName: string,
  surname: string,
): Promise<string> {
  const { cleanId, cleanFirst, cleanSurname } = normalizeIdentityParts(
    idPassportNumber,
    firstName,
    surname,
  );
  const source = `${cleanId}|${cleanFirst}|${cleanSurname}`;
  const encoded = new TextEncoder().encode(source);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `uid_${hex}`;
}

export interface DuplicateIdentityCheckResult {
  isDuplicate: boolean;
  reason?: string;
  identityKey?: string;
}

export async function checkDuplicateIdentity(
  idPassportNumber: string,
  firstName: string,
  surname: string,
  options?: { excludeAgentId?: string; allAgents?: AgentRecord[] },
): Promise<DuplicateIdentityCheckResult> {
  const { cleanId, cleanFirst, cleanSurname } = normalizeIdentityParts(
    idPassportNumber,
    firstName,
    surname,
  );
  if (cleanId.length < 3 || !cleanFirst || !cleanSurname) {
    return { isDuplicate: false };
  }

  if (options?.allAgents && options.allAgents.length > 0) {
    const matched = options.allAgents.find((agent) => {
      if (options.excludeAgentId && agent.agentId === options.excludeAgentId) {
        return false;
      }
      const p = normalizeIdentityParts(
        agent.idPassportNumber,
        agent.firstName,
        agent.surname,
      );
      return (
        p.cleanId === cleanId &&
        p.cleanFirst === cleanFirst &&
        p.cleanSurname === cleanSurname
      );
    });
    if (matched) {
      return {
        isDuplicate: true,
        reason: `Duplicate signup blocked: ${matched.firstName} ${matched.surname} with ID/passport number ${matched.idPassportNumber} is already registered (${matched.cerebusAgentCode}).`,
      };
    }
  }

  const identityKey = await computeIdentityKey(
    idPassportNumber,
    firstName,
    surname,
  );
  try {
    const ref = doc(db, 'identity_registry', identityKey);
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    if (snap.exists()) {
      const existingAgentId = String(snap.data()?.agentId || '');
      if (!options?.excludeAgentId || existingAgentId !== options.excludeAgentId) {
        return {
          isDuplicate: true,
          reason:
            'Duplicate signup blocked: an agent with this ID/passport number, first name, and surname is already registered.',
          identityKey,
        };
      }
    }
  } catch {
    // Non-fatal if offline or unreachable; batch rule also checks existence
  }

  return { isDuplicate: false, identityKey };
}

export async function fetchAssignedAgentCodesFromRegistry(): Promise<string[]> {
  try {
    const snap = await getDocs(collection(db, 'agent_code_registry'));
    return snap.docs
      .map((d) => String(d.data()?.agentCode || d.id || '').trim().toUpperCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function syncMissingRegistriesForExistingAgents(
  agents: AgentRecord[],
): Promise<void> {
  if (agents.length === 0) return;
  try {
    const [codeSnap, identitySnap] = await Promise.all([
      getDocs(collection(db, 'agent_code_registry')),
      getDocs(collection(db, 'identity_registry')),
    ]);
    const existingCodes = new Set(codeSnap.docs.map((d) => d.id.toUpperCase()));
    const existingIdentities = new Set(identitySnap.docs.map((d) => d.id));

    const batch = writeBatch(db);
    let writes = 0;

    for (const agent of agents) {
      const code = sanitizeStr(
        (agent.cerebusAgentCode || '').toUpperCase(),
        FIELD_LIMITS.cerebusAgentCode,
      );
      if (code && /^[A-Za-z0-9\-_]{2,40}$/.test(code) && !existingCodes.has(code)) {
        existingCodes.add(code);
        batch.set(doc(db, 'agent_code_registry', code), {
          agentCode: code,
          agentId: agent.agentId,
          ownerUid: agent.ownerUid || 'system',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        writes++;
      }

      const idParts = normalizeIdentityParts(
        agent.idPassportNumber,
        agent.firstName,
        agent.surname,
      );
      if (idParts.cleanId.length >= 3 && idParts.cleanFirst && idParts.cleanSurname) {
        const identityKey = await computeIdentityKey(
          agent.idPassportNumber,
          agent.firstName,
          agent.surname,
        );
        if (!existingIdentities.has(identityKey)) {
          existingIdentities.add(identityKey);
          batch.set(doc(db, 'identity_registry', identityKey), {
            identityKey,
            agentId: agent.agentId,
            ownerUid: agent.ownerUid || 'system',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          writes++;
        }
      }
      if (writes >= 400) break;
    }

    if (writes > 0) {
      await batch.commit();
    }
  } catch {
    // Non-fatal background sync
  }
}

export async function createAgentWithDocsAndLog(
  input: AgentFormInput,
  actor: UserAccount,
  options?: { selfSignup?: boolean; publicSignup?: boolean; inviteId?: string },
): Promise<CreateAgentResult> {
  const agentId = makeId('agt');
  const emailAddress = sanitizeStr(
    input.emailAddress.toLowerCase(),
    FIELD_LIMITS.email,
  );
  const fullName = getAgentFullName(input);
  const cycleMonth = input.cycleMonth;
  const cutoff = getCutoffStatus(cycleMonth);
  const normalizedAgentCode = sanitizeStr(
    input.cerebusAgentCode.toUpperCase(),
    FIELD_LIMITS.cerebusAgentCode,
  );

  // Check composite identity UID and agent code before provisioning login
  const dupIdentity = await checkDuplicateIdentity(
    input.idPassportNumber,
    input.firstName,
    input.surname,
  );
  if (dupIdentity.isDuplicate) {
    throw new Error(
      dupIdentity.reason ||
        'Duplicate signup blocked: an agent with this ID/passport number, first name, and surname is already registered.',
    );
  }
  const identityKey =
    dupIdentity.identityKey ||
    (await computeIdentityKey(
      input.idPassportNumber,
      input.firstName,
      input.surname,
    ));

  try {
    const codeRef = doc(db, 'agent_code_registry', normalizedAgentCode);
    const codeSnap = await getDocFromServer(codeRef).catch(() => getDoc(codeRef));
    if (codeSnap.exists()) {
      throw new Error(
        `Agent code ${normalizedAgentCode} is already assigned. Please select an unassigned agent code.`,
      );
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('is already assigned')
    ) {
      throw err;
    }
  }

  const shouldProvisionLogin = !options?.selfSignup;
  const provisioned = shouldProvisionLogin
    ? await provisionAgentAuthAccount(
        input.cerebusAgentCode,
        fullName,
        input.username,
      )
    : null;

  const ownerUid = provisioned ? provisioned.user.uid : actor.uid;
  const actorUid =
    options?.publicSignup && provisioned ? provisioned.user.uid : actor.uid;
  const targetDb =
    options?.publicSignup && provisioned ? provisioned.secondaryDb : db;
  const effectiveActorName = sanitizeStr(
    options?.publicSignup ? fullName : actor.displayName,
    120,
  );
  const effectiveActorEmail = sanitizeStr(
    options?.publicSignup
      ? provisioned?.credentials.authEmail || emailAddress
      : actor.email,
    FIELD_LIMITS.email,
  );

  const finalizeBatch = writeBatch(targetDb);
  const docsBatch = writeBatch(targetDb);
  let pendingDocWrites = 0;
  const createdDocIds: string[] = [];

  let idDocId = '';
  let idDocName = '';
  if (input.idFile) {
    idDocId = makeId('doc_id');
    idDocName = sanitizeStr(input.idFile.fileName, 200) || 'id_document';
    const idDocPayload = {
      docId: idDocId,
      agentId,
      ownerUid,
      emailAddress,
      cerebusTeamLeader: sanitizeStr(
        input.cerebusTeamLeader,
        FIELD_LIMITS.cerebusTeamLeader,
      ),
      docCategory: 'id_passport' as DocCategory,
      cycleMonth: '',
      fileName: idDocName,
      mimeType: sanitizeStr(input.idFile.mimeType, 100) || 'application/octet-stream',
      fileSize: Math.max(1, input.idFile.fileSize),
      dataUrl: input.idFile.dataUrl,
      uploadedByUid: actorUid,
      uploadedByName: effectiveActorName,
      uploadedAt: serverTimestamp(),
    };
    docsBatch.set(doc(targetDb, 'agent_documents', idDocId), idDocPayload);
    createdDocIds.push(idDocId);
    pendingDocWrites++;
  }

  let contractDocId = '';
  let contractDocName = '';
  if (input.contractFile) {
    contractDocId = makeId('doc_ct');
    contractDocName = sanitizeStr(input.contractFile.fileName, 200) || 'contract';
    const contractDocPayload = {
      docId: contractDocId,
      agentId,
      ownerUid,
      emailAddress,
      cerebusTeamLeader: sanitizeStr(
        input.cerebusTeamLeader,
        FIELD_LIMITS.cerebusTeamLeader,
      ),
      docCategory: 'contract' as DocCategory,
      cycleMonth: '',
      fileName: contractDocName,
      mimeType: sanitizeStr(input.contractFile.mimeType, 100) || 'application/octet-stream',
      fileSize: Math.max(1, input.contractFile.fileSize),
      dataUrl: input.contractFile.dataUrl,
      uploadedByUid: actorUid,
      uploadedByName: effectiveActorName,
      uploadedAt: serverTimestamp(),
    };
    docsBatch.set(
      doc(targetDb, 'agent_documents', contractDocId),
      contractDocPayload,
    );
    createdDocIds.push(contractDocId);
    pendingDocWrites++;
  }

  let bankDocId = '';
  let bankDocName = '';
  if (input.bankFile) {
    bankDocId = makeId('doc_bk');
    bankDocName = sanitizeStr(input.bankFile.fileName, 200) || 'bank_statement';
    const bankDocPayload = {
      docId: bankDocId,
      agentId,
      ownerUid,
      emailAddress,
      cerebusTeamLeader: sanitizeStr(
        input.cerebusTeamLeader,
        FIELD_LIMITS.cerebusTeamLeader,
      ),
      docCategory: 'bank_statement' as DocCategory,
      cycleMonth,
      fileName: bankDocName,
      mimeType: sanitizeStr(input.bankFile.mimeType, 100) || 'application/octet-stream',
      fileSize: Math.max(1, input.bankFile.fileSize),
      dataUrl: input.bankFile.dataUrl,
      uploadedByUid: actorUid,
      uploadedByName: effectiveActorName,
      uploadedAt: serverTimestamp(),
    };
    docsBatch.set(doc(targetDb, 'agent_documents', bankDocId), bankDocPayload);
    createdDocIds.push(bankDocId);
    pendingDocWrites++;
  }

  let photoDocId = '';
  let photoDocName = '';
  let photoThumbUrl = '';
  if (input.photoFile) {
    photoDocId = makeId('doc_ph');
    photoDocName = sanitizeStr(input.photoFile.fileName, 200) || 'face_photo';
    photoThumbUrl = sanitizeStr(input.photoFile.thumbDataUrl, 80000);
    const photoDocPayload = {
      docId: photoDocId,
      agentId,
      ownerUid,
      emailAddress,
      cerebusTeamLeader: sanitizeStr(
        input.cerebusTeamLeader,
        FIELD_LIMITS.cerebusTeamLeader,
      ),
      docCategory: 'profile_photo' as DocCategory,
      cycleMonth: '',
      fileName: photoDocName,
      mimeType: sanitizeStr(input.photoFile.mimeType, 100) || 'image/jpeg',
      fileSize: Math.max(1, input.photoFile.fileSize),
      dataUrl: input.photoFile.dataUrl,
      uploadedByUid: actorUid,
      uploadedByName: effectiveActorName,
      uploadedAt: serverTimestamp(),
    };
    docsBatch.set(doc(targetDb, 'agent_documents', photoDocId), photoDocPayload);
    createdDocIds.push(photoDocId);
    pendingDocWrites++;
  }

  const resolvedCountryOfBirth = sanitizeStr(
    input.countryOfBirth || input.nationality || 'South Africa',
    FIELD_LIMITS.countryOfBirth,
  );

  const agentPayload = {
    agentId,
    ownerUid,
    createdByUid: actorUid,
    timestamp: serverTimestamp(),
    updatedAt: serverTimestamp(),
    emailAddress,
    cerebusAgentCode: sanitizeStr(
      input.cerebusAgentCode.toUpperCase(),
      FIELD_LIMITS.cerebusAgentCode,
    ),
    geographicArea: sanitizeStr(
      input.geographicArea,
      FIELD_LIMITS.geographicArea,
    ),
    cerebusTeamLeader: sanitizeStr(
      input.cerebusTeamLeader,
      FIELD_LIMITS.cerebusTeamLeader,
    ),
    momoAgent: input.momoAgent || 'No',
    firstName: sanitizeStr(input.firstName, FIELD_LIMITS.firstName),
    middleNames: sanitizeStr(input.middleNames, FIELD_LIMITS.middleNames),
    surname: sanitizeStr(input.surname, FIELD_LIMITS.surname),
    informalName: sanitizeStr(input.informalName, FIELD_LIMITS.informalName),
    nationality: resolvedCountryOfBirth,
    countryOfBirth: resolvedCountryOfBirth,
    countryCode: sanitizeStr(input.countryCode, FIELD_LIMITS.countryCode),
    idDocumentType: input.idDocumentType,
    passportExpiryDate:
      input.idDocumentType !== 'National ID'
        ? sanitizeStr(input.passportExpiryDate, FIELD_LIMITS.passportExpiryDate)
        : '',
    idPassportNumber: sanitizeStr(
      input.idPassportNumber,
      FIELD_LIMITS.idPassportNumber,
    ),
    dateOfBirth: sanitizeStr(input.dateOfBirth, FIELD_LIMITS.dateOfBirth),
    gender: input.gender || 'Male',
    isDisabled: input.isDisabled || 'No',
    disabilityType:
      input.isDisabled === 'Yes'
        ? sanitizeStr(input.disabilityType, FIELD_LIMITS.disabilityType)
        : '',
    residentialAddress: sanitizeStr(
      input.residentialAddress,
      FIELD_LIMITS.residentialAddress,
    ),
    streetNumber: sanitizeStr(input.streetNumber, FIELD_LIMITS.streetNumber),
    streetName: sanitizeStr(input.streetName, FIELD_LIMITS.streetName),
    suburb: sanitizeStr(input.suburb, FIELD_LIMITS.suburb),
    townCity: sanitizeStr(input.townCity, FIELD_LIMITS.townCity),
    postalCode: sanitizeStr(input.postalCode, FIELD_LIMITS.postalCode),
    province: sanitizeStr(input.province, FIELD_LIMITS.province),
    cellphoneNumber: sanitizeStr(input.cellphoneNumber, FIELD_LIMITS.phone),
    whatsappNumber: sanitizeStr(input.whatsappNumber, FIELD_LIMITS.phone),
    email: sanitizeStr(input.email.toLowerCase(), FIELD_LIMITS.email),
    nextOfKinName: sanitizeStr(input.nextOfKinName, FIELD_LIMITS.nextOfKinName),
    nextOfKinContactNumber: sanitizeStr(
      input.nextOfKinContactNumber,
      FIELD_LIMITS.phone,
    ),
    nextOfKinRelationship: sanitizeStr(
      input.nextOfKinRelationship,
      FIELD_LIMITS.nextOfKinRelationship,
    ),
    tShirtStyle: input.tShirtStyle,
    tShirtSize: input.tShirtSize,
    hatSize: input.hatSize || input.tShirtSize,
    yourComments: sanitizeStr(input.yourComments, FIELD_LIMITS.yourComments),
    bankNameAndCode: sanitizeStr(
      input.bankNameAndCode,
      FIELD_LIMITS.bankNameAndCode,
    ),
    accountHolderName: sanitizeStr(
      input.accountHolderName,
      FIELD_LIMITS.accountHolderName,
    ),
    accountType: input.accountType,
    accountNumber: sanitizeStr(input.accountNumber, FIELD_LIMITS.accountNumber),
    latestBankCycle: input.bankFile ? cycleMonth : '',
    latestBankDocId: bankDocId,
    latestBankDocName: bankDocName,
    idDocId,
    idDocName,
    contractDocId,
    contractDocName,
    photoDocId,
    photoDocName,
    photoThumbUrl,
    status: options?.selfSignup || options?.publicSignup ? 'active' : input.status,
  };

  finalizeBatch.set(doc(targetDb, 'agent_code_registry', normalizedAgentCode), {
    agentCode: normalizedAgentCode,
    agentId,
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  finalizeBatch.set(doc(targetDb, 'identity_registry', identityKey), {
    identityKey,
    agentId,
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const fallbackActorEmail = sanitizeStr(
    actor.email || emailAddress,
    FIELD_LIMITS.email,
  );
  const derivedFallbackUsername = fallbackActorEmail
    .toLowerCase()
    .endsWith(`@${AGENT_LOGIN_DOMAIN}`)
    ? fallbackActorEmail.split('@')[0]
    : sanitizeStr(input.username || fallbackActorEmail, 120);
  const signupDetailsLoginUsername = sanitizeStr(
    provisioned?.credentials.loginUsername ||
      derivedFallbackUsername ||
      agentPayload.cerebusAgentCode,
    120,
  );
  const signupDetailsAuthEmail = sanitizeStr(
    provisioned?.credentials.authEmail || fallbackActorEmail || emailAddress,
    FIELD_LIMITS.email,
  );
  const signupSource: SignupSource = options?.publicSignup
    ? 'public_signup'
    : options?.selfSignup
      ? 'self_signup'
      : 'staff_onboarded';

  finalizeBatch.set(doc(targetDb, 'signup_details', agentId), {
    agentId,
    ownerUid: sanitizeStr(ownerUid, 128),
    cerebusAgentCode: agentPayload.cerebusAgentCode,
    cerebusTeamLeader: agentPayload.cerebusTeamLeader,
    geographicArea: agentPayload.geographicArea,
    fullName: sanitizeStr(fullName, 200) || agentPayload.cerebusAgentCode,
    emailAddress,
    cellphoneNumber: agentPayload.cellphoneNumber,
    loginUsername: signupDetailsLoginUsername,
    authEmail: signupDetailsAuthEmail,
    initialTempPassword: sanitizeStr(
      provisioned?.credentials.tempPassword || '',
      120,
    ),
    signupSource,
    inviteId: sanitizeStr(options?.inviteId || '', 128),
    submittedByName: sanitizeStr(effectiveActorName || 'Portal Signup', 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Create initial monthly confirmation record for the selected cycle
  const confirmationId = `${agentId}_${cycleMonth}`;
  const verificationStatus: VerificationStatus = cutoff.isAfterCutoff
    ? 'late_flagged'
    : 'confirmed';

  const confirmationPayload = {
    confirmationId,
    agentId,
    ownerUid,
    agentCode: agentPayload.cerebusAgentCode,
    agentName: sanitizeStr(fullName, 200),
    emailAddress,
    cerebusTeamLeader: agentPayload.cerebusTeamLeader,
    geographicArea: agentPayload.geographicArea,
    cycleMonth,
    cutoffDate: getCutoffDateString(cycleMonth),
    isLateAfterCutoff: cutoff.isAfterCutoff,
    actionKind: 'confirmed_existing' as ActionKind,
    bankNameAndCode: agentPayload.bankNameAndCode,
    accountHolderName: agentPayload.accountHolderName,
    accountType: agentPayload.accountType,
    accountNumber: agentPayload.accountNumber,
    previousBankSummary: '',
    bankDocId,
    bankDocName,
    verificationStatus,
    submittedByUid: actorUid,
    submittedByName: effectiveActorName,
    submittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    verifiedByUid: '',
    verifiedByName: '',
    verifiedAt: '',
    reviewerNotes: '',
  };
  finalizeBatch.set(
    doc(targetDb, 'monthly_confirmations', confirmationId),
    confirmationPayload,
  );

  if (options?.publicSignup && provisioned) {
    const userPayload: Record<string, unknown> = {
      uid: provisioned.user.uid,
      email: provisioned.credentials.authEmail,
      displayName: sanitizeStr(fullName, 120),
      role: 'agent',
      teamLeaderName: '',
      linkedAgentId: agentId,
      accountStatus: 'active',
      hasSignedIn: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (options.inviteId) {
      userPayload.inviteId = sanitizeStr(options.inviteId, 128);
    }
    finalizeBatch.set(doc(targetDb, 'users', provisioned.user.uid), userPayload);
  } else if (
    options?.selfSignup &&
    !options?.publicSignup &&
    actor.role === 'agent'
  ) {
    finalizeBatch.update(doc(targetDb, 'users', actor.uid), {
      linkedAgentId: agentId,
      updatedAt: serverTimestamp(),
    });
  }

  if (options?.inviteId) {
    finalizeBatch.update(doc(targetDb, 'signup_invites', options.inviteId), {
      usedCount: increment(1),
      lastUsedAt: serverTimestamp(),
      lastUsedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
  }

  const logId = makeId('log');
  const changes: AuditChangeItem[] = [
    {
      field: 'Cerebus agent code',
      previousValue: '(new)',
      newValue: agentPayload.cerebusAgentCode,
    },
    {
      field: 'Bank name and code',
      previousValue: '(new)',
      newValue: agentPayload.bankNameAndCode,
    },
    {
      field: 'Account number',
      previousValue: '(new)',
      newValue: agentPayload.accountNumber,
    },
  ];
  if (idDocName) {
    changes.push({
      field: 'Upload ID/passport',
      previousValue: '(none)',
      newValue: idDocName,
    });
  }
  if (contractDocName) {
    changes.push({
      field: 'Upload contract',
      previousValue: '(none)',
      newValue: contractDocName,
    });
  }
  if (bankDocName) {
    changes.push({
      field: 'Upload bank statement',
      previousValue: '(none)',
      newValue: bankDocName,
    });
  }
  if (photoDocName) {
    changes.push({
      field: 'Agent face photo',
      previousValue: '(none)',
      newValue: photoDocName,
    });
  }
  if (input.contractTermsAcceptedAt) {
    changes.push({
      field: 'Contract & Terms and Conditions',
      previousValue: '(pending)',
      newValue: sanitizeStr(
        `Accepted (${input.contractTermsAcceptedAt})`,
        200,
      ),
    });
  }
  if (provisioned) {
    changes.push({
      field: 'Agent portal login',
      previousValue: '(new)',
      newValue: provisioned.credentials.loginUsername,
    });
  }

  finalizeBatch.set(doc(targetDb, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid,
    actorName: effectiveActorName,
    actorEmail: effectiveActorEmail,
    actorRole: options?.publicSignup ? 'agent' : actor.role,
    agentId,
    ownerUid,
    emailAddress,
    agentCode: agentPayload.cerebusAgentCode,
    agentName: sanitizeStr(fullName, 200),
    cerebusTeamLeader: agentPayload.cerebusTeamLeader,
    actionType: 'agent_created' as AuditActionType,
    cycleMonth,
    isLateAfterCutoff: cutoff.isAfterCutoff,
    summary: sanitizeStr(
      options?.publicSignup
        ? `${fullName} submitted onboarding registration for ${agentPayload.cerebusAgentCode} via public signup link (cycle ${cycleMonth}).`
        : `${actor.displayName} onboarded agent ${agentPayload.cerebusAgentCode} (${fullName}) for cycle ${cycleMonth}.`,
      FIELD_LIMITS.summary,
    ),
    changes: changes.slice(0, 30),
  });

  let createdAgentDoc = false;
  let committedDocs = false;
  let currentStepPath = `agents/${agentId}`;

  try {
    // 1. Persist the core agent record first so dependent writes validate cleanly against it
    await setDoc(doc(targetDb, 'agents', agentId), agentPayload);
    createdAgentDoc = true;

    // 2. Persist compliance documents in their dedicated batch
    if (pendingDocWrites > 0) {
      currentStepPath = `agent_documents/${agentId}`;
      await docsBatch.commit();
      committedDocs = true;
    }

    // 3. Persist registries, initial monthly confirmation, user link, and audit trail
    currentStepPath = `monthly_confirmations/${confirmationId}`;
    await finalizeBatch.commit();

    if (!options?.publicSignup && provisioned) {
      currentStepPath = `users/${provisioned.user.uid}`;
      await setDoc(doc(provisioned.secondaryDb, 'users', provisioned.user.uid), {
        uid: provisioned.user.uid,
        email: provisioned.credentials.authEmail,
        displayName: sanitizeStr(fullName, 120),
        role: 'agent',
        teamLeaderName: '',
        linkedAgentId: agentId,
        accountStatus: 'active',
        hasSignedIn: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      agentId,
      credentials: provisioned?.credentials ?? null,
    };
  } catch (error) {
    try {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        currentStepPath,
        provisioned?.secondaryAuth ?? auth,
      );
    } finally {
      if (createdAgentDoc) {
        await deleteDoc(doc(targetDb, 'agents', agentId)).catch(() => {});
      }
      if (committedDocs && createdDocIds.length > 0) {
        await Promise.all(
          createdDocIds.map((id) =>
            deleteDoc(doc(targetDb, 'agent_documents', id)).catch(() => {}),
          ),
        );
      }
      if (provisioned) {
        await provisioned.user.delete().catch(() => {});
      }
    }
    throw error;
  } finally {
    if (provisioned) {
      await signOut(provisioned.secondaryAuth).catch(() => {});
      await terminate(provisioned.secondaryDb).catch(() => {});
      await deleteApp(provisioned.secondaryApp).catch(() => {});
    }
  }
}

function isEffectiveSuperUser(actor: UserAccount): boolean {
  return isSuperUser(actor.role) || isPrimarySuperUserAccount(actor);
}

function isAdminOnlyActor(actor: UserAccount): boolean {
  return actor.role === 'admin' && !isPrimarySuperUserAccount(actor);
}

export async function updateAgentPersonalInfoAndDocs(
  existingAgent: AgentRecord,
  updates: Partial<AgentFormInput>,
  actor: UserAccount,
): Promise<void> {
  if (isAdminOnlyActor(actor)) {
    throw new Error(
      'Admins cannot edit agent personal information directly. Please submit a Change Request for a Super User.',
    );
  }
  const batch = writeBatch(db);
  const agentRef = doc(db, 'agents', existingAgent.agentId);

  const resolvedCountryOfBirth = sanitizeStr(
    updates.countryOfBirth ??
      existingAgent.countryOfBirth ??
      updates.nationality ??
      existingAgent.nationality,
    FIELD_LIMITS.countryOfBirth,
  );
  const nextIdDocType = updates.idDocumentType ?? existingAgent.idDocumentType;
  const nextIsDisabled = updates.isDisabled ?? existingAgent.isDisabled ?? 'No';

  const nextPersonal: Record<string, unknown> = {
    geographicArea: sanitizeStr(
      updates.geographicArea ?? existingAgent.geographicArea,
      FIELD_LIMITS.geographicArea,
    ),
    momoAgent: updates.momoAgent ?? existingAgent.momoAgent ?? 'No',
    firstName: sanitizeStr(
      updates.firstName ?? existingAgent.firstName,
      FIELD_LIMITS.firstName,
    ),
    middleNames: sanitizeStr(
      updates.middleNames ?? existingAgent.middleNames,
      FIELD_LIMITS.middleNames,
    ),
    surname: sanitizeStr(
      updates.surname ?? existingAgent.surname,
      FIELD_LIMITS.surname,
    ),
    informalName: sanitizeStr(
      updates.informalName ?? existingAgent.informalName,
      FIELD_LIMITS.informalName,
    ),
    countryOfBirth: resolvedCountryOfBirth,
    countryCode: sanitizeStr(
      updates.countryCode ?? existingAgent.countryCode,
      FIELD_LIMITS.countryCode,
    ),
    nationality: resolvedCountryOfBirth,
    idDocumentType: nextIdDocType,
    passportExpiryDate:
      nextIdDocType !== 'National ID'
        ? sanitizeStr(
            updates.passportExpiryDate ?? existingAgent.passportExpiryDate,
            FIELD_LIMITS.passportExpiryDate,
          )
        : '',
    idPassportNumber: sanitizeStr(
      updates.idPassportNumber ?? existingAgent.idPassportNumber,
      FIELD_LIMITS.idPassportNumber,
    ),
    dateOfBirth: sanitizeStr(
      updates.dateOfBirth ?? existingAgent.dateOfBirth,
      FIELD_LIMITS.dateOfBirth,
    ),
    gender: updates.gender ?? existingAgent.gender ?? 'Male',
    isDisabled: nextIsDisabled,
    disabilityType:
      nextIsDisabled === 'Yes'
        ? sanitizeStr(
            updates.disabilityType ?? existingAgent.disabilityType,
            FIELD_LIMITS.disabilityType,
          )
        : '',
    residentialAddress: sanitizeStr(
      updates.residentialAddress ?? existingAgent.residentialAddress,
      FIELD_LIMITS.residentialAddress,
    ),
    streetNumber: sanitizeStr(
      updates.streetNumber ?? existingAgent.streetNumber,
      FIELD_LIMITS.streetNumber,
    ),
    streetName: sanitizeStr(
      updates.streetName ?? existingAgent.streetName,
      FIELD_LIMITS.streetName,
    ),
    suburb: sanitizeStr(
      updates.suburb ?? existingAgent.suburb,
      FIELD_LIMITS.suburb,
    ),
    townCity: sanitizeStr(
      updates.townCity ?? existingAgent.townCity,
      FIELD_LIMITS.townCity,
    ),
    postalCode: sanitizeStr(
      updates.postalCode ?? existingAgent.postalCode,
      FIELD_LIMITS.postalCode,
    ),
    province: sanitizeStr(
      updates.province ?? existingAgent.province,
      FIELD_LIMITS.province,
    ),
    cellphoneNumber: sanitizeStr(
      updates.cellphoneNumber ?? existingAgent.cellphoneNumber,
      FIELD_LIMITS.phone,
    ),
    whatsappNumber: sanitizeStr(
      updates.whatsappNumber ?? existingAgent.whatsappNumber,
      FIELD_LIMITS.phone,
    ),
    email: sanitizeStr(
      (updates.email ?? existingAgent.email).toLowerCase(),
      FIELD_LIMITS.email,
    ),
    nextOfKinName: sanitizeStr(
      updates.nextOfKinName ?? existingAgent.nextOfKinName,
      FIELD_LIMITS.nextOfKinName,
    ),
    nextOfKinContactNumber: sanitizeStr(
      updates.nextOfKinContactNumber ?? existingAgent.nextOfKinContactNumber,
      FIELD_LIMITS.phone,
    ),
    nextOfKinRelationship: sanitizeStr(
      updates.nextOfKinRelationship ?? existingAgent.nextOfKinRelationship,
      FIELD_LIMITS.nextOfKinRelationship,
    ),
    tShirtStyle: updates.tShirtStyle ?? existingAgent.tShirtStyle,
    tShirtSize: updates.tShirtSize ?? existingAgent.tShirtSize,
    hatSize: updates.hatSize ?? existingAgent.hatSize ?? existingAgent.tShirtSize,
    yourComments: sanitizeStr(
      updates.yourComments ?? existingAgent.yourComments,
      FIELD_LIMITS.yourComments,
    ),
  };

  if (isEffectiveSuperUser(actor)) {
    nextPersonal.emailAddress = sanitizeStr(
      (updates.emailAddress ?? existingAgent.emailAddress).toLowerCase(),
      FIELD_LIMITS.email,
    );
    nextPersonal.cerebusAgentCode = sanitizeStr(
      (updates.cerebusAgentCode ?? existingAgent.cerebusAgentCode).toUpperCase(),
      FIELD_LIMITS.cerebusAgentCode,
    );
    nextPersonal.cerebusTeamLeader = sanitizeStr(
      updates.cerebusTeamLeader ?? existingAgent.cerebusTeamLeader,
      FIELD_LIMITS.cerebusTeamLeader,
    );
    nextPersonal.status = updates.status ?? existingAgent.status;
  } else if (actor.role === 'team_leader') {
    nextPersonal.status = updates.status ?? existingAgent.status;
  }

  const changes = buildFieldDiffs(
    existingAgent as unknown as Record<string, unknown>,
    nextPersonal,
    PERSONAL_FIELD_LABELS,
  );

  if (updates.idFile) {
    const idDocId = makeId('doc_id');
    const idDocName = sanitizeStr(updates.idFile.fileName, 200);
    batch.set(doc(db, 'agent_documents', idDocId), {
      docId: idDocId,
      agentId: existingAgent.agentId,
      ownerUid: existingAgent.ownerUid,
      emailAddress: existingAgent.emailAddress,
      cerebusTeamLeader: existingAgent.cerebusTeamLeader,
      docCategory: 'id_passport' as DocCategory,
      cycleMonth: '',
      fileName: idDocName,
      mimeType: sanitizeStr(updates.idFile.mimeType, 100),
      fileSize: updates.idFile.fileSize,
      dataUrl: updates.idFile.dataUrl,
      uploadedByUid: actor.uid,
      uploadedByName: sanitizeStr(actor.displayName, 120),
      uploadedAt: serverTimestamp(),
    });
    nextPersonal.idDocId = idDocId;
    nextPersonal.idDocName = idDocName;
    changes.push({
      field: 'Upload ID/passport',
      previousValue: existingAgent.idDocName || '(none)',
      newValue: idDocName,
    });
  }

  if (updates.contractFile) {
    const contractDocId = makeId('doc_ct');
    const contractDocName = sanitizeStr(updates.contractFile.fileName, 200);
    batch.set(doc(db, 'agent_documents', contractDocId), {
      docId: contractDocId,
      agentId: existingAgent.agentId,
      ownerUid: existingAgent.ownerUid,
      emailAddress: existingAgent.emailAddress,
      cerebusTeamLeader: existingAgent.cerebusTeamLeader,
      docCategory: 'contract' as DocCategory,
      cycleMonth: '',
      fileName: contractDocName,
      mimeType: sanitizeStr(updates.contractFile.mimeType, 100),
      fileSize: updates.contractFile.fileSize,
      dataUrl: updates.contractFile.dataUrl,
      uploadedByUid: actor.uid,
      uploadedByName: sanitizeStr(actor.displayName, 120),
      uploadedAt: serverTimestamp(),
    });
    nextPersonal.contractDocId = contractDocId;
    nextPersonal.contractDocName = contractDocName;
    changes.push({
      field: 'Upload contract',
      previousValue: existingAgent.contractDocName || '(none)',
      newValue: contractDocName,
    });
  }

  if (updates.photoFile) {
    const photoDocId = makeId('doc_ph');
    const photoDocName = sanitizeStr(updates.photoFile.fileName, 200);
    const photoThumbUrl = sanitizeStr(updates.photoFile.thumbDataUrl, 80000);
    batch.set(doc(db, 'agent_documents', photoDocId), {
      docId: photoDocId,
      agentId: existingAgent.agentId,
      ownerUid: existingAgent.ownerUid,
      emailAddress: existingAgent.emailAddress,
      cerebusTeamLeader: existingAgent.cerebusTeamLeader,
      docCategory: 'profile_photo' as DocCategory,
      cycleMonth: '',
      fileName: photoDocName,
      mimeType: sanitizeStr(updates.photoFile.mimeType, 100),
      fileSize: updates.photoFile.fileSize,
      dataUrl: updates.photoFile.dataUrl,
      uploadedByUid: actor.uid,
      uploadedByName: sanitizeStr(actor.displayName, 120),
      uploadedAt: serverTimestamp(),
    });
    nextPersonal.photoDocId = photoDocId;
    nextPersonal.photoDocName = photoDocName;
    nextPersonal.photoThumbUrl = photoThumbUrl;
    changes.push({
      field: 'Agent face photo',
      previousValue: existingAgent.photoDocName || '(none)',
      newValue: photoDocName,
    });
  }

  if (changes.length === 0) return;

  if (actor.role === 'agent' && existingAgent.ownerUid !== actor.uid) {
    nextPersonal.ownerUid = actor.uid;
  }

  // Keep identity_registry & agent_code_registry synchronized if edited
  const nextFirstName = String(nextPersonal.firstName);
  const nextSurname = String(nextPersonal.surname);
  const nextIdNumber = String(nextPersonal.idPassportNumber);
  const prevIdParts = normalizeIdentityParts(
    existingAgent.idPassportNumber,
    existingAgent.firstName,
    existingAgent.surname,
  );
  const nextIdParts = normalizeIdentityParts(
    nextIdNumber,
    nextFirstName,
    nextSurname,
  );
  if (
    prevIdParts.cleanId !== nextIdParts.cleanId ||
    prevIdParts.cleanFirst !== nextIdParts.cleanFirst ||
    prevIdParts.cleanSurname !== nextIdParts.cleanSurname
  ) {
    const dupCheck = await checkDuplicateIdentity(
      nextIdNumber,
      nextFirstName,
      nextSurname,
      { excludeAgentId: existingAgent.agentId },
    );
    if (dupCheck.isDuplicate) {
      throw new Error(
        dupCheck.reason ||
          'Duplicate identity detected: another agent already holds this ID/passport number, first name, and surname.',
      );
    }
    if (
      prevIdParts.cleanId.length >= 3 &&
      prevIdParts.cleanFirst &&
      prevIdParts.cleanSurname
    ) {
      const oldIdentityKey = await computeIdentityKey(
        existingAgent.idPassportNumber,
        existingAgent.firstName,
        existingAgent.surname,
      );
      batch.delete(doc(db, 'identity_registry', oldIdentityKey));
    }
    if (dupCheck.identityKey) {
      batch.set(doc(db, 'identity_registry', dupCheck.identityKey), {
        identityKey: dupCheck.identityKey,
        agentId: existingAgent.agentId,
        ownerUid: existingAgent.ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (
    isEffectiveSuperUser(actor) &&
    typeof nextPersonal.cerebusAgentCode === 'string' &&
    nextPersonal.cerebusAgentCode !== existingAgent.cerebusAgentCode
  ) {
    if (existingAgent.cerebusAgentCode) {
      batch.delete(
        doc(
          db,
          'agent_code_registry',
          existingAgent.cerebusAgentCode.toUpperCase(),
        ),
      );
    }
    batch.set(doc(db, 'agent_code_registry', nextPersonal.cerebusAgentCode), {
      agentCode: nextPersonal.cerebusAgentCode,
      agentId: existingAgent.agentId,
      ownerUid: existingAgent.ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(agentRef, {
    ...nextPersonal,
    updatedAt: serverTimestamp(),
  });

  const fullName = getAgentFullName({
    firstName: String(nextPersonal.firstName),
    middleNames: String(nextPersonal.middleNames),
    surname: String(nextPersonal.surname),
  });

  const hasOnlyDocs =
    changes.every(
      (c) =>
        c.field === 'Upload ID/passport' ||
        c.field === 'Upload contract' ||
        c.field === 'Agent face photo',
    ) && changes.length > 0;

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: existingAgent.agentId,
    ownerUid:
      actor.role === 'agent' ? actor.uid : existingAgent.ownerUid,
    emailAddress: existingAgent.emailAddress,
    agentCode: existingAgent.cerebusAgentCode,
    agentName: sanitizeStr(fullName, 200),
    cerebusTeamLeader: existingAgent.cerebusTeamLeader,
    actionType: (hasOnlyDocs
      ? 'document_uploaded'
      : 'personal_info_updated') as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} updated ${changes.length} personal/document field(s) for ${existingAgent.cerebusAgentCode}.`,
      FIELD_LIMITS.summary,
    ),
    changes: changes.slice(0, 30),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `agents/${existingAgent.agentId}`,
    );
  }
}

export async function verifyAgentDocumentsByAdmin(
  agent: AgentRecord,
  docNotes: string,
  actor: UserAccount,
): Promise<void> {
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const notes = sanitizeStr(docNotes, 500);

  batch.update(doc(db, 'agents', agent.agentId), {
    docsAdminConfirmed: true,
    docsAdminConfirmedByUid: actor.uid,
    docsAdminConfirmedByName: sanitizeStr(actor.displayName, 120),
    docsAdminConfirmedAt: nowIso,
    docsVerificationNotes: notes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: getAgentFullName(agent),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_admin_verified' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} verified compliance documents for ${agent.cerebusAgentCode}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Admin Documents Verification',
        previousValue: agent.docsAdminConfirmed ? 'Confirmed' : 'Pending',
        newValue: 'Confirmed',
      },
      ...(notes
        ? [
            {
              field: 'Document Notes',
              previousValue: agent.docsVerificationNotes || '(none)',
              newValue: notes,
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `agents/${agent.agentId}`);
  }
}

export async function confirmAgentDocumentsBySuperUser(
  agent: AgentRecord,
  docNotes: string,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Only Super Users can apply final Super User document confirmation.',
    );
  }
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const notes = sanitizeStr(docNotes, 500);

  batch.update(doc(db, 'agents', agent.agentId), {
    docsSuperConfirmed: true,
    docsSuperConfirmedByUid: actor.uid,
    docsSuperConfirmedByName: sanitizeStr(actor.displayName, 120),
    docsSuperConfirmedAt: nowIso,
    docsVerificationNotes: notes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: getAgentFullName(agent),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_super_confirmed' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} confirmed compliance documents for ${agent.cerebusAgentCode}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Super User Documents Confirmation',
        previousValue: agent.docsSuperConfirmed ? 'Confirmed' : 'Pending',
        newValue: 'Confirmed',
      },
      ...(notes
        ? [
            {
              field: 'Document Notes',
              previousValue: agent.docsVerificationNotes || '(none)',
              newValue: notes,
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `agents/${agent.agentId}`);
  }
}

export async function resetAgentDocumentsVerification(
  agent: AgentRecord,
  docNotes: string,
  actor: UserAccount,
): Promise<void> {
  const batch = writeBatch(db);
  const notes = sanitizeStr(docNotes, 500);

  batch.update(doc(db, 'agents', agent.agentId), {
    docsAdminConfirmed: false,
    docsAdminConfirmedByUid: '',
    docsAdminConfirmedByName: '',
    docsAdminConfirmedAt: '',
    docsSuperConfirmed: false,
    docsSuperConfirmedByUid: '',
    docsSuperConfirmedByName: '',
    docsSuperConfirmedAt: '',
    docsVerificationNotes: notes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: getAgentFullName(agent),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_verification_reset' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} reset document confirmation flags for ${agent.cerebusAgentCode}: ${notes || 'No note'}`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Document Confirmation',
        previousValue: 'Confirmed',
        newValue: 'Reset to pending',
      },
      ...(notes
        ? [
            {
              field: 'Reviewer Note',
              previousValue: agent.docsVerificationNotes || '(none)',
              newValue: notes,
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `agents/${agent.agentId}`);
  }
}

export async function removeSingleAgent(
  agent: AgentRecord,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Admins cannot remove agents directly. Please submit a Change Request for a Super User.',
    );
  }
  try {
    const [confsSnap, docsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'monthly_confirmations'),
          where('agentId', '==', agent.agentId),
        ),
      ),
      getDocs(
        query(
          collection(db, 'agent_documents'),
          where('agentId', '==', agent.agentId),
        ),
      ),
    ]);

    let linkedUserRef: ReturnType<typeof doc> | null = null;
    if (agent.ownerUid && agent.ownerUid !== 'public_signup') {
      const userSnap = await getDoc(doc(db, 'users', agent.ownerUid)).catch(() => null);
      if (userSnap && userSnap.exists() && userSnap.data()?.role === 'agent') {
        linkedUserRef = userSnap.ref;
      }
    }

    const identityKey = await computeIdentityKey(
      agent.idPassportNumber,
      agent.firstName,
      agent.surname,
    );

    const batch = writeBatch(db);
    batch.delete(doc(db, 'agents', agent.agentId));
    batch.delete(doc(db, 'signup_details', agent.agentId));
    if (agent.cerebusAgentCode) {
      batch.delete(
        doc(db, 'agent_code_registry', agent.cerebusAgentCode.toUpperCase()),
      );
    }
    batch.delete(doc(db, 'identity_registry', identityKey));
    if (linkedUserRef) {
      batch.delete(linkedUserRef);
    }
    confsSnap.docs.forEach((d) => batch.delete(d.ref));
    docsSnap.docs.forEach((d) => batch.delete(d.ref));

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      logId,
      timestamp: serverTimestamp(),
      actorUid: actor.uid,
      actorName: sanitizeStr(actor.displayName, 120),
      actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
      actorRole: actor.role,
      agentId: agent.agentId,
      ownerUid: agent.ownerUid,
      emailAddress: agent.emailAddress,
      agentCode: agent.cerebusAgentCode,
      agentName: getAgentFullName(agent),
      cerebusTeamLeader: agent.cerebusTeamLeader,
      actionType: 'agent_created' as AuditActionType,
      cycleMonth: '',
      isLateAfterCutoff: false,
      summary: sanitizeStr(
        `${actor.displayName} removed agent ${agent.cerebusAgentCode} (${getAgentFullName(agent)}) and associated documents.`,
        FIELD_LIMITS.summary,
      ),
      changes: [
        {
          field: 'Agent Status',
          previousValue: agent.status,
          newValue: '(deleted)',
        },
      ],
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `agents/${agent.agentId}`);
  }
}

export async function removeAllAgents(
  actor: UserAccount,
): Promise<{ removedAgents: number; removedConfirmations: number; removedDocs: number; removedUsers: number }> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error('Only Super Users can remove all agents.');
  }
  try {
    const [agentsSnap, confsSnap, docsSnap, signupDetailsSnap, codesSnap, identitiesSnap, bankRegSnap, agentUsersSnap, logsSnap] = await Promise.all([
      getDocs(collection(db, 'agents')),
      getDocs(collection(db, 'monthly_confirmations')),
      getDocs(collection(db, 'agent_documents')),
      getDocs(collection(db, 'signup_details')).catch(() => ({ docs: [] })),
      getDocs(collection(db, 'agent_code_registry')),
      getDocs(collection(db, 'identity_registry')),
      getDocs(collection(db, 'bank_registry')).catch(() => ({ docs: [] })),
      getDocs(query(collection(db, 'users'), where('role', '==', 'agent'))),
      getDocs(collection(db, 'audit_logs')),
    ]);

    const agentLogDocs = logsSnap.docs.filter((d) => {
      const data = d.data();
      return data.agentCode !== 'ACCESS' && data.agentCode !== 'INVITE';
    });

    const refs = [
      ...agentsSnap.docs.map((d) => d.ref),
      ...confsSnap.docs.map((d) => d.ref),
      ...docsSnap.docs.map((d) => d.ref),
      ...signupDetailsSnap.docs.map((d) => d.ref),
      ...codesSnap.docs.map((d) => d.ref),
      ...identitiesSnap.docs.map((d) => d.ref),
      ...bankRegSnap.docs.map((d) => d.ref),
      ...agentUsersSnap.docs.map((d) => d.ref),
      ...agentLogDocs.map((d) => d.ref),
    ];

    const BATCH_LIMIT = 450;
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const chunk = refs.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const logId = makeId('log');
    const logBatch = writeBatch(db);
    logBatch.set(doc(db, 'audit_logs', logId), {
      logId,
      timestamp: serverTimestamp(),
      actorUid: actor.uid,
      actorName: sanitizeStr(actor.displayName, 120),
      actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
      actorRole: actor.role,
      agentId: 'system_purge',
      ownerUid: actor.uid,
      emailAddress: actor.email,
      agentCode: 'PURGE',
      agentName: 'Bulk Agent Purge',
      cerebusTeamLeader: 'Operations',
      actionType: 'agent_created' as AuditActionType,
      cycleMonth: '',
      isLateAfterCutoff: false,
      summary: sanitizeStr(
        `${actor.displayName} purged all ${agentsSnap.size} agent records, ${confsSnap.size} confirmations, ${docsSnap.size} documents, and ${agentUsersSnap.size} agent profiles.`,
        FIELD_LIMITS.summary,
      ),
      changes: [
        {
          field: 'Bulk Action',
          previousValue: 'Multiple agents',
          newValue: 'Purged',
        },
      ],
    });
    await logBatch.commit();

    return {
      removedAgents: agentsSnap.size,
      removedConfirmations: confsSnap.size,
      removedDocs: docsSnap.size,
      removedUsers: agentUsersSnap.size,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'agents/bulk_purge');
  }
}

export async function deleteArchivedUsersAndAgents(
  actor: UserAccount,
): Promise<{ deletedUsers: number; deletedInactiveAgents: number; skippedProtected: number }> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error('Only Super Users can delete archived records.');
  }
  try {
    const actorIsSuper = isEffectiveSuperUser(actor);
    const [usersSnap, inactiveAgentsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(query(collection(db, 'agents'), where('status', '==', 'inactive'))),
    ]);

    const refsToDelete: ReturnType<typeof doc>[] = [];
    let deletedUsers = 0;
    let skippedProtected = 0;

    for (const userDocSnap of usersSnap.docs) {
      const u = userDocSnap.data() as UserAccount;
      if ((u.accountStatus || 'active') !== 'archived') continue;
      const emailLower = (u.email || '').trim().toLowerCase();
      const isBootstrapped = ADMIN_ACTIVATION_EMAILS.includes(emailLower);
      const canDeleteUser =
        u.uid !== actor.uid &&
        !isBootstrapped &&
        (actorIsSuper || u.role === 'agent' || u.role === 'team_leader');
      if (canDeleteUser) {
        refsToDelete.push(userDocSnap.ref);
        deletedUsers += 1;
      } else {
        skippedProtected += 1;
      }
    }

    const inactiveAgents = inactiveAgentsSnap.docs.map((d) => d.data() as AgentRecord);
    for (const agent of inactiveAgents) {
      const [confsSnap, docsSnap] = await Promise.all([
        getDocs(query(collection(db, 'monthly_confirmations'), where('agentId', '==', agent.agentId))),
        getDocs(query(collection(db, 'agent_documents'), where('agentId', '==', agent.agentId))),
      ]);
      const identityKey = await computeIdentityKey(
        agent.idPassportNumber,
        agent.firstName,
        agent.surname,
      );
      refsToDelete.push(doc(db, 'agents', agent.agentId));
      refsToDelete.push(doc(db, 'signup_details', agent.agentId));
      if (agent.cerebusAgentCode) {
        refsToDelete.push(
          doc(db, 'agent_code_registry', agent.cerebusAgentCode.toUpperCase()),
        );
      }
      refsToDelete.push(doc(db, 'identity_registry', identityKey));
      confsSnap.docs.forEach((d) => refsToDelete.push(d.ref));
      docsSnap.docs.forEach((d) => refsToDelete.push(d.ref));
    }

    const BATCH_LIMIT = 450;
    for (let i = 0; i < refsToDelete.length; i += BATCH_LIMIT) {
      const chunk = refsToDelete.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    if (deletedUsers > 0 || inactiveAgents.length > 0) {
      const logId = makeId('log');
      const logBatch = writeBatch(db);
      logBatch.set(doc(db, 'audit_logs', logId), {
        logId,
        timestamp: serverTimestamp(),
        actorUid: actor.uid,
        actorName: sanitizeStr(actor.displayName, 120),
        actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
        actorRole: actor.role,
        agentId: 'system_access',
        ownerUid: actor.uid,
        emailAddress: actor.email,
        agentCode: 'ACCESS',
        agentName: 'Archived Records Purge',
        cerebusTeamLeader: 'Operations',
        actionType: 'user_status_updated' as AuditActionType,
        cycleMonth: '',
        isLateAfterCutoff: false,
        summary: sanitizeStr(
          `${actor.displayName} deleted ${deletedUsers} archived user record(s) and ${inactiveAgents.length} inactive agent record(s).`,
          FIELD_LIMITS.summary,
        ),
        changes: [
          {
            field: 'Archived Cleanup',
            previousValue: `${deletedUsers} archived user(s), ${inactiveAgents.length} inactive agent(s)`,
            newValue: '(deleted)',
          },
        ],
      });
      await logBatch.commit();
    }

    return {
      deletedUsers,
      deletedInactiveAgents: inactiveAgents.length,
      skippedProtected,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'users/archived_purge');
  }
}

export interface DuplicateBankCheckResult {
  isDuplicate: boolean;
  reason?: string;
  bankKey?: string;
  matchedAgentCode?: string;
  matchedAgentName?: string;
}

export interface DuplicateBankCheckOptions {
  excludeAgentId?: string;
  actorRole?: UserRole;
  teamLeaderName?: string;
  includeCollectionScan?: boolean;
}

export async function checkDuplicateBankDetails(
  bankNameAndCode: string,
  accountNumber: string,
  options?: DuplicateBankCheckOptions,
): Promise<DuplicateBankCheckResult> {
  const cleanAccount = accountNumber.trim();
  if (cleanAccount.length < 4) {
    return { isDuplicate: false };
  }
  const bankKey = `${bankNameAndCode}_${cleanAccount}`;
  if (options?.includeCollectionScan === false || !auth.currentUser) {
    return { isDuplicate: false, bankKey };
  }
  try {
    const q = query(
      collection(db, 'agents'),
      where('accountNumber', '==', cleanAccount),
    );
    const snap = await getDocs(q);
    const matches = snap.docs
      .map((d) => d.data() as AgentRecord)
      .filter((a) => !options?.excludeAgentId || a.agentId !== options.excludeAgentId);

    if (matches.length > 0) {
      const matched = matches[0];
      const fullName = `${matched.firstName} ${matched.surname}`.trim();
      return {
        isDuplicate: true,
        reason: `Bank account ${cleanAccount} is already assigned to ${matched.cerebusAgentCode} (${fullName || 'Registered Agent'}).`,
        bankKey,
        matchedAgentCode: matched.cerebusAgentCode,
        matchedAgentName: fullName,
      };
    }
    return {
      isDuplicate: false,
      bankKey,
    };
  } catch {
    return { isDuplicate: false, bankKey };
  }
}

export interface WritePermissionCheckResult {
  allowed: boolean;
  reason?: string;
  path?: string;
  liveConfirmation?: MonthlyConfirmation | null;
}

export async function validateConfirmationWritePermission(
  agent: AgentRecord,
  cycleMonth: string,
  existingConfirmation: MonthlyConfirmation | null | undefined,
  actor: UserAccount,
): Promise<WritePermissionCheckResult> {
  const confirmationId = `${agent.agentId}_${cycleMonth}`;
  const path = `monthly_confirmations/${confirmationId}`;

  let liveConfirmation: MonthlyConfirmation | null = existingConfirmation ?? null;
  try {
    const snap = await getDoc(doc(db, 'monthly_confirmations', confirmationId));
    if (snap.exists()) {
      liveConfirmation = snap.data() as MonthlyConfirmation;
    }
  } catch {
    // Non-fatal if cannot read prior
  }

  if (actor.role === 'admin' || actor.role === 'super_user') {
    return { allowed: true, path, liveConfirmation };
  }

  if (actor.role === 'team_leader') {
    if (
      agent.cerebusTeamLeader &&
      actor.teamLeaderName &&
      agent.cerebusTeamLeader.toLowerCase() === actor.teamLeaderName.toLowerCase()
    ) {
      return { allowed: true, path, liveConfirmation };
    }
    return {
      allowed: false,
      reason: `You are assigned to ${actor.teamLeaderName || 'another team'}, but this agent is under ${agent.cerebusTeamLeader || 'unassigned'}.`,
      path,
      liveConfirmation,
    };
  }

  // Role is agent
  const isOwner =
    agent.ownerUid === actor.uid ||
    (Boolean(agent.emailAddress) && Boolean(actor.email) && agent.emailAddress.toLowerCase() === actor.email.toLowerCase());

  if (!isOwner) {
    return {
      allowed: false,
      reason: 'You can only update and confirm your own agent dossier.',
      path,
      liveConfirmation,
    };
  }

  if (liveConfirmation?.verificationStatus === 'verified') {
    return {
      allowed: false,
      reason: `Cycle ${cycleMonth} has already been verified and locked for payout.`,
      path,
      liveConfirmation,
    };
  }

  return { allowed: true, path, liveConfirmation };
}

export interface MonthlyBankingSubmission {
  agent: AgentRecord;
  cycleMonth: string;
  actionKind: ActionKind;
  bankNameAndCode: string;
  accountHolderName: string;
  accountType: AccountType;
  accountNumber: string;
  bankFile?: ProcessedUploadFile | null;
  existingConfirmation?: MonthlyConfirmation | null;
}

export async function submitMonthlyBankConfirmation(
  payload: MonthlyBankingSubmission,
  actor: UserAccount,
): Promise<void> {
  const { agent, cycleMonth, actionKind, existingConfirmation } = payload;
  const confirmationId = `${agent.agentId}_${cycleMonth}`;
  const cutoff = getCutoffStatus(cycleMonth);
  const confirmationRef = doc(db, 'monthly_confirmations', confirmationId);

  let resolvedExisting = existingConfirmation ?? null;
  if (!resolvedExisting) {
    try {
      const existingSnap = await getDoc(confirmationRef);
      if (existingSnap.exists()) {
        resolvedExisting = existingSnap.data() as MonthlyConfirmation;
      }
    } catch {
      // Document may not exist yet or cannot be read prior to write
    }
  }

  if (
    resolvedExisting?.verificationStatus === 'verified' &&
    actor.role === 'agent'
  ) {
    throw new Error(
      `Cycle ${cycleMonth} is already verified for payout and cannot be modified by an agent.`,
    );
  }

  const nextBank = {
    bankNameAndCode: sanitizeStr(
      payload.bankNameAndCode,
      FIELD_LIMITS.bankNameAndCode,
    ),
    accountHolderName: sanitizeStr(
      payload.accountHolderName,
      FIELD_LIMITS.accountHolderName,
    ),
    accountType: payload.accountType,
    accountNumber: sanitizeStr(
      payload.accountNumber,
      FIELD_LIMITS.accountNumber,
    ),
  };

  const bankDiffs = buildFieldDiffs(
    agent as unknown as Record<string, unknown>,
    nextBank,
    BANKING_FIELD_LABELS,
  );

  const actualActionKind: ActionKind =
    bankDiffs.length > 0 ? 'updated_banking' : actionKind;

  const batch = writeBatch(db);
  const agentFullName = sanitizeStr(
    getAgentFullName(agent) || agent.emailAddress || agent.cerebusAgentCode,
    200,
  );
  const actorDisplayName = sanitizeStr(
    actor.displayName || actor.email || agentFullName,
    120,
  );
  const resolvedOwnerUid =
    actor.role === 'agent' ? actor.uid : agent.ownerUid;

  let bankDocId = resolvedExisting?.bankDocId || '';
  let bankDocName = resolvedExisting?.bankDocName || '';

  if (payload.bankFile) {
    bankDocId = makeId('doc_bk');
    bankDocName = sanitizeStr(payload.bankFile.fileName, 200);
    batch.set(doc(db, 'agent_documents', bankDocId), {
      docId: bankDocId,
      agentId: agent.agentId,
      ownerUid: resolvedOwnerUid,
      emailAddress: agent.emailAddress,
      cerebusTeamLeader: agent.cerebusTeamLeader,
      docCategory: 'bank_statement' as DocCategory,
      cycleMonth,
      fileName: bankDocName,
      mimeType: sanitizeStr(payload.bankFile.mimeType, 100),
      fileSize: payload.bankFile.fileSize,
      dataUrl: payload.bankFile.dataUrl,
      uploadedByUid: actor.uid,
      uploadedByName: actorDisplayName,
      uploadedAt: serverTimestamp(),
    });
    bankDiffs.push({
      field: `Upload bank for ${cycleMonth}`,
      previousValue: resolvedExisting?.bankDocName || '(none)',
      newValue: bankDocName,
    });
  }

  const verificationStatus: VerificationStatus = cutoff.isAfterCutoff
    ? 'late_flagged'
    : 'confirmed';

  const previousBankSummary =
    bankDiffs.some((d) => !d.field.startsWith('Upload bank'))
      ? sanitizeStr(
          `${agent.bankNameAndCode} · ${agent.accountType} · ${agent.accountNumber}`,
          240,
        )
      : resolvedExisting?.previousBankSummary || '';

  if (resolvedExisting) {
    batch.update(confirmationRef, {
      ownerUid: resolvedOwnerUid,
      actionKind: actualActionKind,
      isLateAfterCutoff: cutoff.isAfterCutoff,
      ...nextBank,
      previousBankSummary,
      bankDocId,
      bankDocName,
      verificationStatus,
      submittedByUid: actor.uid,
      submittedByName: actorDisplayName,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(confirmationRef, {
      confirmationId,
      agentId: agent.agentId,
      ownerUid: resolvedOwnerUid,
      agentCode: agent.cerebusAgentCode,
      agentName: agentFullName,
      emailAddress: agent.emailAddress,
      cerebusTeamLeader: agent.cerebusTeamLeader,
      geographicArea: agent.geographicArea,
      cycleMonth,
      cutoffDate: getCutoffDateString(cycleMonth),
      isLateAfterCutoff: cutoff.isAfterCutoff,
      actionKind: actualActionKind,
      ...nextBank,
      previousBankSummary,
      bankDocId,
      bankDocName,
      verificationStatus,
      submittedByUid: actor.uid,
      submittedByName: actorDisplayName,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      verifiedByUid: '',
      verifiedByName: '',
      verifiedAt: '',
      reviewerNotes: '',
    });
  }

  // Only update master agent record when banking fields, latest bank proof, or ownerUid changed
  const needsOwnerSync = actor.role === 'agent' && agent.ownerUid !== actor.uid;
  const hasBankingValueChanges =
    nextBank.bankNameAndCode !== agent.bankNameAndCode ||
    nextBank.accountHolderName !== agent.accountHolderName ||
    nextBank.accountType !== agent.accountType ||
    nextBank.accountNumber !== agent.accountNumber;

  if (hasBankingValueChanges || payload.bankFile || needsOwnerSync) {
    const agentUpdate: Record<string, unknown> = {
      ...nextBank,
      updatedAt: serverTimestamp(),
    };
    if (needsOwnerSync) {
      agentUpdate.ownerUid = actor.uid;
    }
    if (payload.bankFile) {
      agentUpdate.latestBankCycle = cycleMonth;
      agentUpdate.latestBankDocId = bankDocId;
      agentUpdate.latestBankDocName = bankDocName;
    }
    batch.update(doc(db, 'agents', agent.agentId), agentUpdate);
  }

  const auditChanges: AuditChangeItem[] =
    bankDiffs.length > 0
      ? bankDiffs
      : [
          {
            field: `Cycle ${cycleMonth} Attestation`,
            previousValue: resolvedExisting?.verificationStatus || 'pending',
            newValue: `Confirmed existing (${nextBank.bankNameAndCode} · ${nextBank.accountNumber})`,
          },
        ];

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: actorDisplayName,
    actorEmail: sanitizeStr(actor.email || agent.emailAddress, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: resolvedOwnerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: agentFullName,
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: (actualActionKind === 'updated_banking'
      ? 'banking_updated'
      : 'monthly_confirmed') as AuditActionType,
    cycleMonth,
    isLateAfterCutoff: cutoff.isAfterCutoff,
    summary: sanitizeStr(
      actualActionKind === 'updated_banking'
        ? `${actorDisplayName} updated banking details for ${agent.cerebusAgentCode} (${cycleMonth}${cutoff.isAfterCutoff ? ' · Late after 2nd' : ''}).`
        : `${actorDisplayName} confirmed existing banking details for ${agent.cerebusAgentCode} (${cycleMonth}${cutoff.isAfterCutoff ? ' · Late after 2nd' : ''}).`,
      FIELD_LIMITS.summary,
    ),
    changes: auditChanges.slice(0, 30),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `monthly_confirmations/${confirmationId}`,
    );
  }
}

export async function verifyOrRejectMonthlyPayment(
  confirmation: MonthlyConfirmation,
  decision: 'admin_verified' | 'verified' | 'rejected',
  reviewerNotes: string,
  actor: UserAccount,
): Promise<void> {
  if (decision === 'verified' && !isEffectiveSuperUser(actor)) {
    throw new Error(
      'Only Super Users can apply final Super User payment confirmation.',
    );
  }
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const notes = sanitizeStr(reviewerNotes, FIELD_LIMITS.reviewerNotes);

  const updateData: Record<string, unknown> = {
    verificationStatus: decision,
    reviewerNotes: notes,
    updatedAt: serverTimestamp(),
  };

  if (decision === 'admin_verified') {
    updateData.adminConfirmed = true;
    updateData.adminConfirmedByUid = actor.uid;
    updateData.adminConfirmedByName = sanitizeStr(actor.displayName, 120);
    updateData.adminConfirmedAt = nowIso;
  } else if (decision === 'verified') {
    updateData.verifiedByUid = actor.uid;
    updateData.verifiedByName = sanitizeStr(actor.displayName, 120);
    updateData.verifiedAt = nowIso;
    updateData.superConfirmed = true;
    updateData.superConfirmedByUid = actor.uid;
    updateData.superConfirmedByName = sanitizeStr(actor.displayName, 120);
    updateData.superConfirmedAt = nowIso;
  }

  batch.update(doc(db, 'monthly_confirmations', confirmation.confirmationId), updateData);

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: confirmation.agentId,
    ownerUid: confirmation.ownerUid,
    emailAddress: confirmation.emailAddress,
    agentCode: confirmation.agentCode,
    agentName: confirmation.agentName,
    cerebusTeamLeader: confirmation.cerebusTeamLeader,
    actionType: (decision === 'admin_verified'
      ? 'payment_admin_verified'
      : decision === 'verified'
        ? 'payment_verified'
        : 'payment_rejected') as AuditActionType,
    cycleMonth: confirmation.cycleMonth,
    isLateAfterCutoff: confirmation.isLateAfterCutoff,
    summary: sanitizeStr(
      decision === 'admin_verified'
        ? `${actor.displayName} (Admin) verified ${confirmation.agentCode} for ${confirmation.cycleMonth} payout.`
        : decision === 'verified'
          ? `${actor.displayName} verified ${confirmation.agentCode} for ${confirmation.cycleMonth} payout.`
          : `${actor.displayName} flagged ${confirmation.agentCode} (${confirmation.cycleMonth}) for correction: ${notes || 'Details require update'}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Verification status',
        previousValue: confirmation.verificationStatus,
        newValue: decision,
      },
      ...(notes
        ? [
            {
              field: 'Reviewer notes',
              previousValue: confirmation.reviewerNotes || '(none)',
              newValue: notes,
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `monthly_confirmations/${confirmation.confirmationId}`,
    );
  }
}

export async function batchVerifyMonthlyPayments(
  confirmations: MonthlyConfirmation[],
  actor: UserAccount,
  notesByConf?: Record<string, string>,
): Promise<number> {
  if (confirmations.length === 0) return 0;
  const decision: VerificationStatus = isEffectiveSuperUser(actor)
    ? 'verified'
    : 'admin_verified';
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';

  const BATCH_SIZE = 200;
  for (let i = 0; i < confirmations.length; i += BATCH_SIZE) {
    const chunk = confirmations.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);

    for (const conf of chunk) {
      const confRef = doc(db, 'monthly_confirmations', conf.confirmationId);
      const note = (notesByConf?.[conf.confirmationId] || conf.reviewerNotes || '').trim();

      const updateData: Record<string, unknown> = {
        verificationStatus: decision,
        updatedAt: serverTimestamp(),
      };
      if (decision === 'admin_verified') {
        updateData.adminConfirmed = true;
        updateData.adminConfirmedByUid = actor.uid;
        updateData.adminConfirmedByName = sanitizeStr(actor.displayName, 120);
        updateData.adminConfirmedAt = nowIso;
      } else {
        updateData.verifiedByUid = actor.uid;
        updateData.verifiedByName = sanitizeStr(actor.displayName, 120);
        updateData.verifiedAt = nowIso;
        updateData.superConfirmed = true;
        updateData.superConfirmedByUid = actor.uid;
        updateData.superConfirmedByName = sanitizeStr(actor.displayName, 120);
        updateData.superConfirmedAt = nowIso;
      }
      if (note) {
        updateData.reviewerNotes = sanitizeStr(note, FIELD_LIMITS.reviewerNotes);
      }
      batch.update(confRef, updateData);

      const logId = makeId('log');
      batch.set(doc(db, 'audit_logs', logId), {
        logId,
        timestamp: serverTimestamp(),
        actorUid: actor.uid,
        actorName: sanitizeStr(actor.displayName, 120),
        actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
        actorRole: actor.role,
        agentId: conf.agentId,
        ownerUid: conf.ownerUid,
        emailAddress: conf.emailAddress,
        agentCode: conf.agentCode,
        agentName: conf.agentName,
        cerebusTeamLeader: conf.cerebusTeamLeader,
        actionType: (decision === 'admin_verified'
          ? 'payment_admin_verified'
          : 'payment_verified') as AuditActionType,
        cycleMonth: conf.cycleMonth,
        isLateAfterCutoff: conf.isLateAfterCutoff,
        summary: sanitizeStr(
          decision === 'admin_verified'
            ? `${actor.displayName} (Admin) batch verified ${conf.agentCode} for ${conf.cycleMonth} payout.`
            : `${actor.displayName} batch verified ${conf.agentCode} for ${conf.cycleMonth} payout.`,
          FIELD_LIMITS.summary,
        ),
        changes: [
          {
            field: 'Verification status',
            previousValue: conf.verificationStatus,
            newValue: decision,
          },
        ],
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'monthly_confirmations/batch');
    }
  }

  return confirmations.length;
}

export async function updateUserRole(
  targetUser: UserAccount,
  role: UserRole,
  teamLeaderName: string,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Admins cannot assign or modify user roles directly. Please submit a Change Request for a Super User.',
    );
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    role,
    teamLeaderName: sanitizeStr(teamLeaderName, 120),
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: targetUser.linkedAgentId || 'system_access',
    ownerUid: targetUser.uid,
    emailAddress: targetUser.email,
    agentCode: 'ACCESS',
    agentName: targetUser.displayName,
    cerebusTeamLeader: sanitizeStr(teamLeaderName || 'Operations', 120),
    actionType: 'role_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} set ${targetUser.email} role to ${role}${teamLeaderName ? ` (${teamLeaderName})` : ''}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Access role',
        previousValue: targetUser.role,
        newValue: role,
      },
      ...(teamLeaderName !== (targetUser.teamLeaderName || '')
        ? [
            {
              field: 'Assigned team leader',
              previousValue: targetUser.teamLeaderName || '(none)',
              newValue: teamLeaderName || '(none)',
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `users/${targetUser.uid}`,
    );
  }
}

export async function updateUserAccountStatus(
  targetUser: UserAccount,
  status: UserAccountStatus,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Admins cannot disable, archive, or restore users directly. Please submit a Change Request for a Super User.',
    );
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    accountStatus: status,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: targetUser.linkedAgentId || 'system_access',
    ownerUid: targetUser.uid,
    emailAddress: targetUser.email,
    agentCode: 'ACCESS',
    agentName: targetUser.displayName,
    cerebusTeamLeader: sanitizeStr(targetUser.teamLeaderName || 'Operations', 120),
    actionType: 'user_status_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} updated status for ${targetUser.email} to ${status}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Account status',
        previousValue: targetUser.accountStatus || 'active',
        newValue: status,
      },
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function deleteUserAccount(
  targetUser: UserAccount,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Admins cannot remove users directly. Please submit a Change Request for a Super User.',
    );
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', targetUser.uid));

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: targetUser.linkedAgentId || 'system_access',
    ownerUid: targetUser.uid,
    emailAddress: targetUser.email,
    agentCode: 'ACCESS',
    agentName: targetUser.displayName,
    cerebusTeamLeader: sanitizeStr(targetUser.teamLeaderName || 'Operations', 120),
    actionType: 'role_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} deleted user account ${targetUser.email}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Account',
        previousValue: targetUser.email,
        newValue: '(deleted)',
      },
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${targetUser.uid}`);
  }
}

export interface ProvisionPlatformUserInput {
  displayName: string;
  loginOrEmail?: string;
  role: UserRole;
  teamLeaderName?: string;
  linkedAgentId?: string;
  actor: UserAccount;
}

export interface ProvisionPlatformUserResult {
  user: UserAccount;
  credentials: GeneratedAgentCredentials;
}

export async function provisionPlatformUserAccount(
  input: ProvisionPlatformUserInput,
): Promise<ProvisionPlatformUserResult> {
  const cleanName = sanitizeStr(input.displayName, 120);
  if (!cleanName) {
    throw new Error('Display name is required to create an account.');
  }
  const cleanRole: UserRole = input.role;
  const cleanLeader =
    cleanRole === 'team_leader' ? sanitizeStr(input.teamLeaderName, 120) : '';
  if (cleanRole === 'team_leader' && !cleanLeader) {
    throw new Error('Team Scope is required when assigning the Team Leader role.');
  }
  if (!isEffectiveSuperUser(input.actor)) {
    throw new Error(
      'Only Super Users can create user logins or assign roles. Admins can submit a Change Request.',
    );
  }

  const rawLogin = (input.loginOrEmail || '').trim().toLowerCase();
  const hasExplicitEmail = rawLogin.includes('@');
  const appName = `user_provision_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });

  const tempPassword = generateTempPassword(12);
  let createdUser: User | null = null;
  let loginUsername = '';
  let authEmail = '';

  try {
    if (hasExplicitEmail) {
      authEmail = sanitizeStr(rawLogin, FIELD_LIMITS.email);
      loginUsername = authEmail;
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          authEmail,
          tempPassword,
        );
        createdUser = cred.user;
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        if (code === 'auth/email-already-in-use') {
          throw new Error(
            `An authentication account for ${authEmail} already exists.`,
          );
        }
        if (code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method).',
          );
        }
        throw err;
      }
    } else {
      const baseSource = rawLogin || cleanName.replace(/\s+/g, '.');
      for (let attempt = 0; attempt < 4; attempt++) {
        const suffix =
          attempt === 0 ? undefined : Math.random().toString(36).slice(2, 6);
        loginUsername = buildAgentLoginUsername(baseSource, suffix);
        authEmail = `${loginUsername}@${AGENT_LOGIN_DOMAIN}`;
        try {
          const cred = await createUserWithEmailAndPassword(
            secondaryAuth,
            authEmail,
            tempPassword,
          );
          createdUser = cred.user;
          break;
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          if (code === 'auth/email-already-in-use' && attempt < 3) {
            continue;
          }
          if (code === 'auth/operation-not-allowed') {
            throw new Error(
              'Email/Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method).',
            );
          }
          throw err;
        }
      }
    }

    if (!createdUser) {
      throw new Error('Could not generate a unique portal login.');
    }

    await updateProfile(createdUser, { displayName: cleanName }).catch(() => {});
    await createdUser.getIdToken(true);
    await secondaryAuth.authStateReady();
    const secondaryDb = createFirestoreClient(secondaryApp);

    const linkedAgentId = sanitizeStr(input.linkedAgentId, 128);
    const initialUserDoc = {
      uid: createdUser.uid,
      email: authEmail,
      displayName: cleanName,
      role: 'agent' as UserRole,
      teamLeaderName: '',
      linkedAgentId,
      accountStatus: 'active' as UserAccountStatus,
      hasSignedIn: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(secondaryDb, 'users', createdUser.uid), initialUserDoc);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `users/${createdUser.uid}`,
        secondaryAuth,
      );
    }

    const batch = writeBatch(db);
    if (cleanRole !== 'agent' || cleanLeader) {
      batch.update(doc(db, 'users', createdUser.uid), {
        role: cleanRole,
        teamLeaderName: cleanLeader,
        updatedAt: serverTimestamp(),
      });
    }
    if (linkedAgentId) {
      batch.update(doc(db, 'agents', linkedAgentId), {
        ownerUid: createdUser.uid,
        updatedAt: serverTimestamp(),
      });
    }

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      logId,
      timestamp: serverTimestamp(),
      actorUid: input.actor.uid,
      actorName: sanitizeStr(input.actor.displayName, 120),
      actorEmail: sanitizeStr(input.actor.email, FIELD_LIMITS.email),
      actorRole: input.actor.role,
      agentId: linkedAgentId || 'system_access',
      ownerUid: createdUser.uid,
      emailAddress: authEmail,
      agentCode: 'ACCESS',
      agentName: cleanName,
      cerebusTeamLeader: cleanLeader || 'Operations',
      actionType: 'role_updated' as AuditActionType,
      cycleMonth: '',
      isLateAfterCutoff: false,
      summary: sanitizeStr(
        `${input.actor.displayName} provisioned ${authEmail} with ${cleanRole}${cleanLeader ? ` (${cleanLeader})` : ''} role.`,
        FIELD_LIMITS.summary,
      ),
      changes: [
        {
          field: 'Access role',
          previousValue: '(new)',
          newValue: cleanRole,
        },
        ...(cleanLeader
          ? [
              {
                field: 'Assigned team leader',
                previousValue: '(none)',
                newValue: cleanLeader,
              },
            ]
          : []),
      ],
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${createdUser.uid}`);
    }

    return {
      user: {
        ...initialUserDoc,
        role: cleanRole,
        teamLeaderName: cleanLeader,
      },
      credentials: {
        loginUsername,
        authEmail,
        tempPassword,
      },
    };
  } catch (err) {
    if (createdUser) {
      await createdUser.delete().catch(() => {});
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function fetchSignupInvite(
  inviteId: string,
): Promise<SignupInvite | null> {
  try {
    const snap = await getDoc(doc(db, 'signup_invites', inviteId));
    if (!snap.exists()) return null;
    return snap.data() as SignupInvite;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `signup_invites/${inviteId}`);
    return null;
  }
}

export interface RegisterWithInviteParams {
  invite: SignupInvite;
  displayName: string;
  email: string;
  password: string;
  method?: 'password';
}

export async function registerWithSignupInvite(
  params: RegisterWithInviteParams,
): Promise<UserAccount> {
  const { invite, displayName } = params;
  if (!params.email || !params.password) {
    throw new Error('Email and password are required for staff signup.');
  }
  const cred = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password,
  );
  const user = cred.user;
  await updateProfile(user, {
    displayName: sanitizeStr(displayName, 120),
  });

  const userRef = doc(db, 'users', user.uid);
  const now = serverTimestamp();
  const profile: UserAccount = {
    uid: user.uid,
    email: sanitizeStr((user.email || params.email || '').toLowerCase(), FIELD_LIMITS.email),
    displayName: sanitizeStr(displayName || user.displayName || 'Staff Member', 120),
    role: invite.role,
    teamLeaderName: sanitizeStr(invite.teamLeaderName || '', 120),
    linkedAgentId: '',
    inviteId: invite.inviteId,
    createdAt: now,
    updatedAt: now,
    accountStatus: 'active',
  };

  const batch = writeBatch(db);
  batch.set(userRef, profile);
  batch.update(doc(db, 'signup_invites', invite.inviteId), {
    usedCount: increment(1),
    lastUsedAt: now,
    lastUsedByUid: user.uid,
    updatedAt: now,
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: now,
    actorUid: user.uid,
    actorName: profile.displayName,
    actorEmail: profile.email,
    actorRole: profile.role,
    agentId: 'invite_registration',
    ownerUid: user.uid,
    emailAddress: profile.email,
    agentCode: 'INVITE',
    agentName: profile.displayName,
    cerebusTeamLeader: profile.teamLeaderName || 'Operations',
    actionType: 'invite_claimed' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: `${profile.displayName} registered as ${profile.role} using invite ${invite.inviteId}.`,
    changes: [
      {
        field: 'Role',
        previousValue: '(new)',
        newValue: profile.role,
      },
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  return profile;
}

export async function fetchDocumentById(
  docId: string,
): Promise<AgentDocument | null> {
  try {
    const snap = await getDoc(doc(db, 'agent_documents', docId));
    if (!snap.exists()) return null;
    return snap.data() as AgentDocument;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `agent_documents/${docId}`,
    );
  }
}

const LEGACY_PRESET_AGENT_IDS = [
  'agt_crb_0104',
  'agt_crb_0118',
  'agt_crb_0129',
  'agt_crb_0142',
  'agt_crb_0155',
  'agt_crb_0167',
];

export async function purgeLegacySeededData(): Promise<number> {
  const checks = await Promise.all([
    ...LEGACY_PRESET_AGENT_IDS.map((id) => getDoc(doc(db, 'agents', id))),
    ...LEGACY_PRESET_AGENT_IDS.map((id) =>
      getDoc(doc(db, 'audit_logs', `log_seed_${id}`)),
    ),
  ]);

  const hasLegacyRecords = checks.some((snap) => snap.exists());
  if (!hasLegacyRecords) return 0;

  const batch = writeBatch(db);
  for (const agentId of LEGACY_PRESET_AGENT_IDS) {
    batch.delete(doc(db, 'agents', agentId));
    batch.delete(doc(db, 'monthly_confirmations', `${agentId}_202609`));
    batch.delete(doc(db, 'monthly_confirmations', `${agentId}_202611`));
    batch.delete(doc(db, 'monthly_confirmations', `${agentId}_202612`));
    batch.delete(doc(db, 'agent_documents', `doc_id_${agentId}`));
    batch.delete(doc(db, 'agent_documents', `doc_ct_${agentId}`));
    batch.delete(doc(db, 'agent_documents', `doc_bk_202609_${agentId}`));
    batch.delete(doc(db, 'agent_documents', `doc_bk_202611_${agentId}`));
    batch.delete(doc(db, 'audit_logs', `log_seed_${agentId}`));
  }

  try {
    await batch.commit();
    return LEGACY_PRESET_AGENT_IDS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'agents/legacy_preset');
  }
}

export interface ResetLedgerResult {
  deletedAgents: number;
  deletedConfirmations: number;
  deletedDocuments: number;
  deletedLogs: number;
  deletedAgentUsers: number;
}

export async function fetchLinkedUserForSignupDetails(
  ownerUid: string,
): Promise<UserAccount | null> {
  if (!ownerUid || ownerUid === 'public_signup') return null;
  try {
    const snap = await getDoc(doc(db, 'users', ownerUid));
    if (!snap.exists()) return null;
    return snap.data() as UserAccount;
  } catch {
    return null;
  }
}

export async function fetchSignupDetailsByAgentId(
  agentId: string,
): Promise<SignupDetailsRecord | null> {
  if (!agentId) return null;
  try {
    const snap = await getDoc(doc(db, 'signup_details', agentId));
    if (!snap.exists()) return null;
    return snap.data() as SignupDetailsRecord;
  } catch {
    return null;
  }
}

export async function sendAgentPasswordReset(email: string): Promise<void> {
  const cleanEmail = sanitizeStr(email, FIELD_LIMITS.email).toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('A valid email address is required to send a reset link.');
  }
  if (cleanEmail.endsWith(`@${AGENT_LOGIN_DOMAIN.toLowerCase()}`)) {
    throw new Error(
      'Portal-only usernames cannot receive reset emails. Ask a Super User to issue a new temporary login instead.',
    );
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export interface IssuedPortalCredentialsResult {
  signupDetail: SignupDetailsRecord;
  user: UserAccount;
  credentials: GeneratedAgentCredentials;
}

export async function issueFreshAgentPortalCredentials(
  agent: AgentRecord,
  actor: UserAccount,
  preferredUsername?: string,
): Promise<IssuedPortalCredentialsResult> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error(
      'Only Super Users can generate new portal login credentials.',
    );
  }

  const fullName =
    [agent.firstName, agent.middleNames, agent.surname]
      .filter(Boolean)
      .join(' ')
      .trim() || agent.cerebusAgentCode;

  const provisioned = await provisionAgentAuthAccount(
    agent.cerebusAgentCode,
    fullName,
    preferredUsername,
  );

  const newUid = provisioned.user.uid;

  try {
    const userPayload = {
      uid: newUid,
      email: provisioned.credentials.authEmail,
      displayName: sanitizeStr(fullName, 120) || agent.cerebusAgentCode,
      role: 'agent' as UserRole,
      teamLeaderName: '',
      linkedAgentId: agent.agentId,
      accountStatus: 'active' as UserAccountStatus,
      hasSignedIn: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(
        doc(provisioned.secondaryDb, 'users', newUid),
        userPayload,
      );
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `users/${newUid}`,
        provisioned.secondaryAuth,
      );
    }

    const existingSignupSnap = await getDoc(
      doc(db, 'signup_details', agent.agentId),
    ).catch(() => null);
    if (existingSignupSnap?.exists()) {
      await deleteDoc(doc(db, 'signup_details', agent.agentId));
    }

    const confsSnap = await getDocs(
      query(
        collection(db, 'monthly_confirmations'),
        where('agentId', '==', agent.agentId),
      ),
    ).catch(() => null);

    const batch = writeBatch(db);
    batch.update(doc(db, 'agents', agent.agentId), {
      ownerUid: newUid,
      updatedAt: serverTimestamp(),
    });

    if (confsSnap && !confsSnap.empty) {
      for (const cDoc of confsSnap.docs) {
        batch.update(cDoc.ref, {
          ownerUid: newUid,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const signupDetailPayload = {
      agentId: agent.agentId,
      ownerUid: sanitizeStr(newUid, 128),
      cerebusAgentCode: sanitizeStr(
        agent.cerebusAgentCode,
        FIELD_LIMITS.cerebusAgentCode,
      ),
      cerebusTeamLeader: sanitizeStr(
        agent.cerebusTeamLeader,
        FIELD_LIMITS.cerebusTeamLeader,
      ),
      geographicArea: sanitizeStr(
        agent.geographicArea,
        FIELD_LIMITS.geographicArea,
      ),
      fullName: sanitizeStr(fullName, 200) || agent.cerebusAgentCode,
      emailAddress: sanitizeStr(
        agent.emailAddress || provisioned.credentials.authEmail,
        FIELD_LIMITS.email,
      ),
      cellphoneNumber: sanitizeStr(
        agent.cellphoneNumber || '0000000',
        FIELD_LIMITS.phone,
      ),
      loginUsername: sanitizeStr(provisioned.credentials.loginUsername, 120),
      authEmail: sanitizeStr(
        provisioned.credentials.authEmail,
        FIELD_LIMITS.email,
      ),
      initialTempPassword: sanitizeStr(
        provisioned.credentials.tempPassword,
        120,
      ),
      signupSource: 'staff_onboarded' as SignupSource,
      inviteId: '',
      submittedByName: sanitizeStr(actor.displayName || 'Super User', 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'signup_details', agent.agentId), signupDetailPayload);

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      logId,
      timestamp: serverTimestamp(),
      actorUid: actor.uid,
      actorName: sanitizeStr(actor.displayName, 120),
      actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
      actorRole: actor.role,
      agentId: agent.agentId,
      ownerUid: newUid,
      emailAddress: sanitizeStr(
        agent.emailAddress || provisioned.credentials.authEmail,
        FIELD_LIMITS.email,
      ),
      agentCode: sanitizeStr(agent.cerebusAgentCode, 40) || 'AG',
      agentName: sanitizeStr(fullName, 200) || agent.cerebusAgentCode,
      cerebusTeamLeader: sanitizeStr(agent.cerebusTeamLeader, 120) || 'Operations',
      actionType: 'role_updated' as AuditActionType,
      cycleMonth: '',
      isLateAfterCutoff: false,
      summary: sanitizeStr(
        `${actor.displayName} issued new portal login credentials (${provisioned.credentials.loginUsername}) for ${agent.cerebusAgentCode}.`,
        FIELD_LIMITS.summary,
      ),
      changes: [
        {
          field: 'Portal login username',
          previousValue: sanitizeStr(agent.ownerUid || '(earlier)', 120),
          newValue: provisioned.credentials.loginUsername,
        },
      ],
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `signup_details/${agent.agentId}`,
      );
    }

    return {
      signupDetail: {
        ...signupDetailPayload,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      user: {
        ...userPayload,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      credentials: provisioned.credentials,
    };
  } catch (err) {
    await provisioned.user.delete().catch(() => {});
    throw err;
  } finally {
    await signOut(provisioned.secondaryAuth).catch(() => {});
    await terminate(provisioned.secondaryDb).catch(() => {});
    await deleteApp(provisioned.secondaryApp).catch(() => {});
  }
}

export async function resetAllLedgerData(
  actor: UserAccount,
): Promise<ResetLedgerResult> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error('Only Super Users can clear the ledger database.');
  }

  try {
    const [agentsSnap, confsSnap, docsSnap, signupDetailsSnap, logsSnap, agentUsersSnap, codesSnap, identitiesSnap] =
      await Promise.all([
        getDocs(collection(db, 'agents')),
        getDocs(collection(db, 'monthly_confirmations')),
        getDocs(collection(db, 'agent_documents')),
        getDocs(collection(db, 'signup_details')).catch(() => ({ docs: [] })),
        getDocs(collection(db, 'audit_logs')),
        getDocs(query(collection(db, 'users'), where('role', '==', 'agent'))),
        getDocs(collection(db, 'agent_code_registry')),
        getDocs(collection(db, 'identity_registry')),
      ]);

    const refs = [
      ...agentsSnap.docs.map((d) => d.ref),
      ...confsSnap.docs.map((d) => d.ref),
      ...docsSnap.docs.map((d) => d.ref),
      ...signupDetailsSnap.docs.map((d) => d.ref),
      ...logsSnap.docs.map((d) => d.ref),
      ...agentUsersSnap.docs.map((d) => d.ref),
      ...codesSnap.docs.map((d) => d.ref),
      ...identitiesSnap.docs.map((d) => d.ref),
    ];

    const BATCH_LIMIT = 450;
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const chunk = refs.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    return {
      deletedAgents: agentsSnap.size,
      deletedConfirmations: confsSnap.size,
      deletedDocuments: docsSnap.size,
      deletedLogs: logsSnap.size,
      deletedAgentUsers: agentUsersSnap.size,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'agents/reset_demo');
  }
}

export interface CreateChangeRequestInput {
  category: ChangeRequestCategory;
  targetType: 'agent' | 'user';
  targetId: string;
  targetCode: string;
  targetName: string;
  targetEmail: string;
  cerebusTeamLeader: string;
  fieldSummary: string;
  requestedChanges: string;
  reason: string;
}

export async function createChangeRequest(
  input: CreateChangeRequestInput,
  actor: UserAccount,
): Promise<string> {
  if (!isAdminOrSuper(actor.role) && !isPrimarySuperUserAccount(actor)) {
    throw new Error('Only Admins or Super Users can submit change requests.');
  }

  const fieldSummary = sanitizeStr(input.fieldSummary, 200);
  const requestedChanges = sanitizeStr(input.requestedChanges, 1000);
  const targetName = sanitizeStr(input.targetName, 200);
  const targetId = sanitizeStr(input.targetId, 140) || 'system_access';
  const targetCode = sanitizeStr(input.targetCode, 40) || 'REQUEST';
  const targetEmail = sanitizeStr(input.targetEmail, FIELD_LIMITS.email);
  const cerebusTeamLeader = sanitizeStr(input.cerebusTeamLeader, 120) || 'Operations';
  const reason = sanitizeStr(input.reason, 500);

  if (!fieldSummary || !requestedChanges || !targetName) {
    throw new Error(
      'Please specify the target, fields to update, and requested change details.',
    );
  }

  const requestId = makeId('req');
  const now = serverTimestamp();

  const payload = {
    requestId,
    category: input.category,
    status: 'pending' as const,
    targetType: input.targetType,
    targetId,
    targetCode: targetCode.length >= 1 ? targetCode : 'REQUEST',
    targetName,
    targetEmail,
    cerebusTeamLeader,
    fieldSummary,
    requestedChanges,
    reason,
    requestedByUid: actor.uid,
    requestedByName: sanitizeStr(actor.displayName || actor.email, 120),
    requestedByEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    requestedByRole: actor.role,
    resolvedByUid: '',
    resolvedByName: '',
    resolvedAt: '',
    resolutionNotes: '',
    createdAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'change_requests', requestId), payload);

  const logId = makeId('log');
  const safeAgentCode = targetCode.length >= 2 ? targetCode : 'REQ';
  const safeAgentName = targetName.length >= 2 ? targetName : `${targetName} Request`;
  const safeAuditEmail =
    targetEmail.length >= 3 ? targetEmail : sanitizeStr(actor.email, FIELD_LIMITS.email);

  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: now,
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName || actor.email, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: input.targetType === 'agent' ? targetId : 'system_access',
    ownerUid: actor.uid,
    emailAddress: safeAuditEmail,
    agentCode: safeAgentCode,
    agentName: safeAgentName,
    cerebusTeamLeader,
    actionType: 'change_request_created' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName || actor.email} requested ${input.category.replace('_', ' ')} change for ${targetName} (${fieldSummary}).`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: fieldSummary,
        previousValue: '(change requested)',
        newValue: sanitizeStr(requestedChanges, 240),
      },
    ],
  });

  try {
    await batch.commit();
    return requestId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `change_requests/${requestId}`);
  }
}

export async function resolveChangeRequest(
  request: ChangeRequestRecord,
  decision: 'approved' | 'rejected',
  resolutionNotes: string,
  actor: UserAccount,
): Promise<void> {
  if (!isEffectiveSuperUser(actor)) {
    throw new Error('Only Super Users can approve or reject change requests.');
  }
  if (request.status !== 'pending') {
    throw new Error('This change request has already been resolved.');
  }

  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const notes = sanitizeStr(resolutionNotes, 500);
  const batch = writeBatch(db);

  batch.update(doc(db, 'change_requests', request.requestId), {
    status: decision,
    resolvedByUid: actor.uid,
    resolvedByName: sanitizeStr(actor.displayName || actor.email, 120),
    resolvedAt: nowIso,
    resolutionNotes: notes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  const safeAgentCode = request.targetCode.length >= 2 ? request.targetCode : 'REQ';
  const safeAgentName =
    request.targetName.length >= 2 ? request.targetName : `${request.targetName} Request`;
  const safeAuditEmail =
    request.targetEmail && request.targetEmail.length >= 3
      ? request.targetEmail
      : sanitizeStr(actor.email, FIELD_LIMITS.email);

  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName: sanitizeStr(actor.displayName || actor.email, 120),
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: request.targetType === 'agent' ? request.targetId : 'system_access',
    ownerUid: actor.uid,
    emailAddress: safeAuditEmail,
    agentCode: safeAgentCode,
    agentName: safeAgentName,
    cerebusTeamLeader: request.cerebusTeamLeader || 'Operations',
    actionType: 'change_request_resolved' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName || actor.email} ${decision === 'approved' ? 'approved & marked completed' : 'rejected'} change request for ${request.targetName} (${request.fieldSummary}).`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Change Request Status',
        previousValue: 'pending',
        newValue: decision,
      },
      ...(notes
        ? [
            {
              field: 'Resolution Notes',
              previousValue: '(none)',
              newValue: notes,
            },
          ]
        : []),
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `change_requests/${request.requestId}`,
    );
  }
}

