import { deleteApp, FirebaseApp, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  DocumentReference,
  enableNetwork,
  Firestore,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  createFirestoreClient,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AccountType,
  ActionKind,
  AGENT_LOGIN_DOMAIN,
  AgentDocument,
  AgentLocation,
  AgentRecord,
  AgentStatus,
  AuditActionType,
  AuditChangeItem,
  ADMIN_LOGIN_EMAIL,
  BOOTSTRAPPED_ADMIN_EMAIL,
  BOOTSTRAPPED_SUPER_USER_NAME,
  CreateAgentResult,
  DocCategory,
  FIELD_LIMITS,
  GeneratedAgentCredentials,
  IdDocumentType,
  isAdminOrSuper,
  isPrimarySuperUserAccount,
  isSuperUser,
  MonthlyConfirmation,
  OFFICIAL_TEAM_LEADERS,
  ProcessedProfilePhoto,
  ProcessedUploadFile,
  SignupInvite,
  TShirtSize,
  TShirtStyle,
  UserAccount,
  UserAccountStatus,
  UserRole,
  VerificationStatus,
} from '../types';
import {
  buildFieldDiffs,
  getAgentFullName,
  getCutoffDateString,
  toMillis,
} from '../utils/cycleUtils';
import {
  extractAgentLocation,
  formatCoordinates,
  hasValidCoordinates,
} from '../utils/locationUtils';

function sanitizeStr(val: string | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function sanitizeNoSpaces(val: string | undefined, max: number): string {
  return (val ?? '').replace(/\s+/g, '').slice(0, max);
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '_');
}

interface LocationInputSource {
  location?: AgentLocation | null;
  locationLat?: number;
  locationLng?: number;
  locationAccuracy?: number;
  locationCapturedAt?: string;
}

function buildLocationFields(
  source: LocationInputSource,
): Record<string, unknown> {
  const lat = source.location?.latitude ?? source.locationLat;
  const lng = source.location?.longitude ?? source.locationLng;
  const accuracy = source.location?.accuracyMeters ?? source.locationAccuracy;
  const rawCapturedAt =
    source.location?.capturedAt ?? source.locationCapturedAt;

  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !hasValidCoordinates(lat, lng)
  ) {
    return {};
  }

  const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
  const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;
  const cleanCapturedAt = sanitizeStr(
    rawCapturedAt || new Date().toISOString().slice(0, 19) + 'Z',
    40,
  );
  const cleanAccuracy =
    typeof accuracy === 'number' &&
    Number.isFinite(accuracy) &&
    accuracy >= 0 &&
    accuracy <= 1_000_000
      ? Math.round(accuracy)
      : undefined;

  const locationMap: AgentLocation = {
    latitude: roundedLat,
    longitude: roundedLng,
    capturedAt: cleanCapturedAt,
    ...(cleanAccuracy !== undefined ? { accuracyMeters: cleanAccuracy } : {}),
  };

  const result: Record<string, unknown> = {
    location: locationMap,
    locationLat: roundedLat,
    locationLng: roundedLng,
    locationCapturedAt: cleanCapturedAt,
  };
  if (cleanAccuracy !== undefined) {
    result.locationAccuracy = cleanAccuracy;
  }
  return result;
}

export const PERSONAL_FIELD_LABELS: Record<string, string> = {
  emailAddress: 'Email Address',
  cerebusAgentCode: 'Cerebus agent code',
  geographicArea: 'Geographic area',
  cerebusTeamLeader: 'Cerebus team leader',
  firstName: 'First name',
  middleNames: 'Middle names',
  surname: 'Surname',
  nationality: 'Nationality',
  idDocumentType: 'ID document type',
  idPassportNumber: 'ID/Passport number',
  cellphoneNumber: 'Cellphone number',
  whatsappNumber: 'Whatsapp number',
  email: 'Email',
  tShirtStyle: 'T-shirt style',
  tShirtSize: 'T-shirt size',
  yourComments: 'Your comments',
  status: 'Agent status',
};

export const BANKING_FIELD_LABELS: Record<string, string> = {
  bankNameAndCode: 'Bank name and code',
  accountHolderName: 'Account holder name',
  accountType: 'Account type',
  accountNumber: 'Account number',
};

export function normalizeAccountNumber(accountNumber: string): string {
  return (accountNumber || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

export async function computeBankRegistryKey(
  accountNumber: string,
): Promise<string> {
  const normalized = normalizeAccountNumber(accountNumber);
  const encoded = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `bk_${hashHex}`;
}

export interface DuplicateBankCheckResult {
  isDuplicate: boolean;
  normalizedAccountNumber: string;
  bankKey: string;
  matchedAgentId?: string;
  matchedAgentCode?: string;
  matchedBankName?: string;
  reason?: string;
}

export async function checkDuplicateBankDetails(
  _bankNameAndCode: string,
  accountNumber: string,
  options?: {
    excludeAgentId?: string;
    actorRole?: UserRole;
    teamLeaderName?: string;
    includeCollectionScan?: boolean;
  },
): Promise<DuplicateBankCheckResult> {
  const normalized = normalizeAccountNumber(accountNumber);
  if (normalized.length < 4) {
    return {
      isDuplicate: false,
      normalizedAccountNumber: normalized,
      bankKey: '',
    };
  }

  const bankKey = await computeBankRegistryKey(normalized);

  try {
    const regSnap = await getDoc(doc(db, 'bank_registry', bankKey));
    if (regSnap.exists()) {
      const reg = regSnap.data() as { agentId?: string };
      if (!options?.excludeAgentId || reg.agentId !== options.excludeAgentId) {
        let matchedAgentCode: string | undefined;
        let matchedBankName: string | undefined;

        if (
          reg.agentId &&
          (isAdminOrSuper(options?.actorRole) ||
            options?.actorRole === 'team_leader')
        ) {
          try {
            const agentSnap = await getDoc(doc(db, 'agents', reg.agentId));
            if (agentSnap.exists()) {
              const matched = agentSnap.data() as AgentRecord;
              matchedAgentCode = matched.cerebusAgentCode;
              matchedBankName = matched.bankNameAndCode;
            }
          } catch {
            // Non-readable cross-team agent; omit PII details
          }
        }

        const detailSuffix = matchedAgentCode
          ? ` (assigned to ${matchedAgentCode}${matchedBankName ? ` · ${matchedBankName}` : ''})`
          : '';

        return {
          isDuplicate: true,
          normalizedAccountNumber: normalized,
          bankKey,
          matchedAgentId: reg.agentId,
          matchedAgentCode,
          matchedBankName,
          reason: `Duplicate bank details detected: this account number is already registered in the added banks${detailSuffix}.`,
        };
      }
    }
  } catch {
    // If registry check fails transiently, fall through to collection scan when permitted
  }

  if (options?.includeCollectionScan && auth.currentUser) {
    try {
      if (
        isAdminOrSuper(options.actorRole) ||
        options.actorRole === 'team_leader'
      ) {
        const agentsSnap = await getDocs(collection(db, 'agents'));
        for (const docSnap of agentsSnap.docs) {
          const existingAgent = docSnap.data() as AgentRecord;
          if (
            options.excludeAgentId &&
            existingAgent.agentId === options.excludeAgentId
          ) {
            continue;
          }
          if (normalizeAccountNumber(existingAgent.accountNumber) === normalized) {
            return {
              isDuplicate: true,
              normalizedAccountNumber: normalized,
              bankKey,
              matchedAgentId: existingAgent.agentId,
              matchedAgentCode: existingAgent.cerebusAgentCode,
              matchedBankName: existingAgent.bankNameAndCode,
              reason: `Duplicate bank details detected: this account number is already registered in the added banks (${existingAgent.cerebusAgentCode} · ${existingAgent.bankNameAndCode}).`,
            };
          }
        }
      }
    } catch {
      // Ignore unauthorized collection scan fallback
    }
  }

  return {
    isDuplicate: false,
    normalizedAccountNumber: normalized,
    bankKey,
  };
}

export async function ensureUserProfile(
  firebaseUser: User,
): Promise<UserAccount> {
  const uid = firebaseUser.uid;
  const email = sanitizeStr(
    (firebaseUser.email || '').toLowerCase(),
    FIELD_LIMITS.email,
  );
  const defaultName =
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
      ? BOOTSTRAPPED_SUPER_USER_NAME
      : email.split('@')[0] || 'Cerebus User';
  const displayName = sanitizeStr(
    firebaseUser.displayName || defaultName,
    120,
  );
  const userRef = doc(db, 'users', uid);

  const parsedSignInMs = firebaseUser.metadata.lastSignInTime
    ? Date.parse(firebaseUser.metadata.lastSignInTime)
    : Date.now();
  const authSignInMs = Number.isFinite(parsedSignInMs)
    ? parsedSignInMs
    : Date.now();
  const authSignInTs = Timestamp.fromMillis(authSignInMs);

  let account: UserAccount;
  try {
    let snap;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        snap = await getDoc(userRef);
        break;
      } catch (readErr) {
        const msg =
          readErr instanceof Error ? readErr.message.toLowerCase() : '';
        const code =
          typeof readErr === 'object' && readErr !== null && 'code' in readErr
            ? String((readErr as { code: unknown }).code)
            : '';
        const isTransientOffline =
          code === 'unavailable' ||
          msg.includes('client is offline') ||
          msg.includes('failed to get document');
        if (!isTransientOffline || attempt === 2) {
          throw readErr;
        }
        await enableNetwork(db).catch(() => {});
        await new Promise((resolve) =>
          setTimeout(resolve, attempt === 0 ? 500 : 1200),
        );
      }
    }
    if (!snap) {
      throw new Error('Failed to load user profile.');
    }
    if (snap.exists()) {
      account = snap.data() as UserAccount;
      if (
        account.accountStatus === 'disabled' ||
        account.accountStatus === 'archived'
      ) {
        return account;
      }

      const isSuperCandidate =
        email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ||
        email === ADMIN_LOGIN_EMAIL.toLowerCase();
      const shouldPromoteBootstrappedSuperUser =
        isSuperCandidate && account.role !== 'super_user';
      const existingSignInMs = account.lastSignInAt
        ? toMillis(account.lastSignInAt)
        : 0;
      const shouldSyncLastSignIn =
        !account.lastSignInAt ||
        Math.abs(authSignInMs - existingSignInMs) >= 1000;
      const needsFirstSignInFlag =
        account.hasSignedIn !== true || !account.firstSignInAt;

      if (
        shouldPromoteBootstrappedSuperUser ||
        shouldSyncLastSignIn ||
        needsFirstSignInFlag
      ) {
        const resolvedFirstSignInAt =
          account.firstSignInAt ||
          (account.lastSignInAt ? account.lastSignInAt : authSignInTs);
        const patch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (shouldPromoteBootstrappedSuperUser) {
          patch.role = 'super_user';
        }
        if (needsFirstSignInFlag) {
          patch.hasSignedIn = true;
          patch.firstSignInAt = resolvedFirstSignInAt;
        }
        if (shouldSyncLastSignIn) {
          patch.lastSignInAt = authSignInTs;
        }
        await updateDoc(userRef, patch);
        account = {
          ...account,
          ...(shouldPromoteBootstrappedSuperUser
            ? { role: 'super_user' as UserRole }
            : {}),
          ...(needsFirstSignInFlag
            ? { hasSignedIn: true, firstSignInAt: resolvedFirstSignInAt }
            : {}),
          ...(shouldSyncLastSignIn ? { lastSignInAt: authSignInTs } : {}),
        };
      }
    } else {
      const initialRole: UserRole =
        email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ||
        email === ADMIN_LOGIN_EMAIL.toLowerCase()
          ? 'super_user'
          : 'agent';
      const newProfile = {
        uid,
        email,
        displayName,
        role: initialRole,
        teamLeaderName: '',
        linkedAgentId: '',
        accountStatus: 'active' as UserAccountStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        hasSignedIn: true,
        firstSignInAt: authSignInTs,
        lastSignInAt: authSignInTs,
      };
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
  emailAddress: string;
  cerebusAgentCode: string;
  geographicArea: string;
  cerebusTeamLeader: string;
  firstName: string;
  middleNames: string;
  surname: string;
  nationality: string;
  idDocumentType: IdDocumentType;
  idPassportNumber: string;
  cellphoneNumber: string;
  whatsappNumber: string;
  email: string;
  tShirtStyle: TShirtStyle;
  tShirtSize: TShirtSize;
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
  location?: AgentLocation | null;
  locationLat?: number;
  locationLng?: number;
  locationAccuracy?: number;
  locationCapturedAt?: string;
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
  secondaryApp: FirebaseApp | null;
  secondaryAuth: Auth;
  secondaryDb: Firestore;
  user: User;
  isPrimarySession: boolean;
  credentials: GeneratedAgentCredentials;
}

async function provisionAgentAuthAccount(
  agentCode: string,
  fullName: string,
  preferPrimaryAuth = false,
): Promise<ProvisionedAgentSession> {
  const usePrimarySession = preferPrimaryAuth && !auth.currentUser;
  const secondaryApp = usePrimarySession
    ? null
    : initializeApp(
        firebaseConfig,
        `provision_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      );
  const targetAuth = usePrimarySession
    ? auth
    : initializeAuth(secondaryApp!, {
        persistence: inMemoryPersistence,
      });
  let secondaryDb: Firestore | null = null;

  const tempPassword = generateTempPassword(12);
  let createdUser: User | null = null;
  let loginUsername = '';
  let authEmail = '';

  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const suffix =
        attempt === 0
          ? undefined
          : Math.random().toString(36).slice(2, 6);
      loginUsername = buildAgentLoginUsername(agentCode, suffix);
      authEmail = `${loginUsername}@${AGENT_LOGIN_DOMAIN}`;
      try {
        const cred = await createUserWithEmailAndPassword(
          targetAuth,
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

    if (!createdUser) {
      throw new Error('Could not generate a unique agent login username.');
    }

    await updateProfile(createdUser, {
      displayName: sanitizeStr(fullName, 120),
    }).catch(() => {});

    await targetAuth.authStateReady();
    await createdUser.getIdToken(true);

    if (usePrimarySession) {
      secondaryDb = db;
    } else {
      secondaryDb = createFirestoreClient(secondaryApp!);
    }
    await new Promise((resolve) => setTimeout(resolve, 80));

    return {
      secondaryApp,
      secondaryAuth: targetAuth,
      secondaryDb,
      user: createdUser,
      isPrimarySession: usePrimarySession,
      credentials: {
        loginUsername,
        authEmail,
        tempPassword,
      },
    };
  } catch (err) {
    await signOut(targetAuth).catch(() => {});
    if (secondaryApp) {
      if (secondaryDb) {
        await terminate(secondaryDb).catch(() => {});
      }
      await deleteApp(secondaryApp).catch(() => {});
    }
    throw err;
  }
}

export async function createAgentWithDocsAndLog(
  input: AgentFormInput,
  actor: UserAccount,
  options?: { selfSignup?: boolean; publicSignup?: boolean; inviteId?: string },
): Promise<CreateAgentResult> {
  const agentId = makeId('agt');
  const emailAddress = sanitizeNoSpaces(
    input.emailAddress.toLowerCase(),
    FIELD_LIMITS.email,
  );
  const fullName = getAgentFullName(input);
  const cycleMonth = input.cycleMonth;

  const normalizedFullName = fullName.trim().toLowerCase();
  const matchingOfficialTl = OFFICIAL_TEAM_LEADERS.find(
    (tl) => tl.toLowerCase() === normalizedFullName,
  );
  if (
    matchingOfficialTl &&
    input.cerebusTeamLeader.trim().toLowerCase() !==
      matchingOfficialTl.toLowerCase()
  ) {
    throw new Error('A team leader cannot belong to another team leader.');
  }

  const dupCheck = await checkDuplicateBankDetails(
    input.bankNameAndCode,
    input.accountNumber,
    {
      actorRole: options?.publicSignup ? undefined : actor.role,
      teamLeaderName: actor.teamLeaderName,
      includeCollectionScan: !options?.publicSignup && !options?.selfSignup,
    },
  );
  if (dupCheck.isDuplicate) {
    throw new Error(
      dupCheck.reason ||
        'Duplicate bank details detected: this account number is already registered in the added banks.',
    );
  }

  const shouldProvisionLogin = !options?.selfSignup;
  const provisioned = shouldProvisionLogin
    ? await provisionAgentAuthAccount(
        input.cerebusAgentCode,
        fullName,
        Boolean(options?.publicSignup),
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

  const docWrites: Array<{ id: string; payload: Record<string, unknown> }> = [];

  let idDocId = '';
  let idDocName = '';
  if (input.idFile) {
    idDocId = makeId('doc_id');
    idDocName = sanitizeStr(input.idFile.fileName, 200);
    docWrites.push({
      id: idDocId,
      payload: {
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
        mimeType: sanitizeStr(input.idFile.mimeType, 100),
        fileSize: input.idFile.fileSize,
        dataUrl: input.idFile.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: effectiveActorName,
        uploadedAt: serverTimestamp(),
      },
    });
  }

  let contractDocId = '';
  let contractDocName = '';
  if (input.contractFile) {
    contractDocId = makeId('doc_ct');
    contractDocName = sanitizeStr(input.contractFile.fileName, 200);
    docWrites.push({
      id: contractDocId,
      payload: {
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
        mimeType: sanitizeStr(input.contractFile.mimeType, 100),
        fileSize: input.contractFile.fileSize,
        dataUrl: input.contractFile.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: effectiveActorName,
        uploadedAt: serverTimestamp(),
      },
    });
  }

  let bankDocId = '';
  let bankDocName = '';
  if (input.bankFile) {
    bankDocId = makeId('doc_bk');
    bankDocName = sanitizeStr(input.bankFile.fileName, 200);
    docWrites.push({
      id: bankDocId,
      payload: {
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
        mimeType: sanitizeStr(input.bankFile.mimeType, 100),
        fileSize: input.bankFile.fileSize,
        dataUrl: input.bankFile.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: effectiveActorName,
        uploadedAt: serverTimestamp(),
      },
    });
  }

  let photoDocId = '';
  let photoDocName = '';
  let photoThumbUrl = '';
  if (input.photoFile) {
    photoDocId = makeId('doc_ph');
    photoDocName = sanitizeStr(input.photoFile.fileName, 200);
    photoThumbUrl = sanitizeStr(input.photoFile.thumbDataUrl, 80000);
    docWrites.push({
      id: photoDocId,
      payload: {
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
        mimeType: sanitizeStr(input.photoFile.mimeType, 100),
        fileSize: input.photoFile.fileSize,
        dataUrl: input.photoFile.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: effectiveActorName,
        uploadedAt: serverTimestamp(),
      },
    });
  }

  const locationFields = buildLocationFields(input);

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
    firstName: sanitizeStr(input.firstName, FIELD_LIMITS.firstName),
    middleNames: sanitizeStr(input.middleNames, FIELD_LIMITS.middleNames),
    surname: sanitizeStr(input.surname, FIELD_LIMITS.surname),
    nationality: sanitizeStr(input.nationality, FIELD_LIMITS.nationality),
    idDocumentType: input.idDocumentType,
    idPassportNumber: sanitizeStr(
      input.idPassportNumber,
      FIELD_LIMITS.idPassportNumber,
    ),
    cellphoneNumber: sanitizeNoSpaces(input.cellphoneNumber, FIELD_LIMITS.phone),
    whatsappNumber: sanitizeNoSpaces(input.whatsappNumber, FIELD_LIMITS.phone),
    email: sanitizeNoSpaces(input.email.toLowerCase(), FIELD_LIMITS.email),
    tShirtStyle: input.tShirtStyle,
    tShirtSize: input.tShirtSize,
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
    ...locationFields,
    status: options?.selfSignup || options?.publicSignup ? 'active' : input.status,
    docsAdminConfirmed: false,
    docsAdminConfirmedByUid: '',
    docsAdminConfirmedByName: '',
    docsAdminConfirmedAt: '',
    docsSuperConfirmed: false,
    docsSuperConfirmedByUid: '',
    docsSuperConfirmedByName: '',
    docsSuperConfirmedAt: '',
    docsVerificationNotes: '',
  };

  const confirmationId = `${agentId}_${cycleMonth}`;
  const verificationStatus: VerificationStatus = 'confirmed';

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
    isLateAfterCutoff: false,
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
    adminConfirmed: false,
    adminConfirmedByUid: '',
    adminConfirmedByName: '',
    adminConfirmedAt: '',
    superConfirmed: false,
    superConfirmedByUid: '',
    superConfirmedByName: '',
    superConfirmedAt: '',
    ...locationFields,
  };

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
  if (provisioned) {
    changes.push({
      field: 'Agent portal login',
      previousValue: '(new)',
      newValue: provisioned.credentials.loginUsername,
    });
  }
  const createdLoc = extractAgentLocation(
    locationFields as LocationInputSource,
  );
  if (createdLoc) {
    changes.push({
      field: 'Current location (GPS)',
      previousValue: '(none)',
      newValue: formatCoordinates(createdLoc.latitude, createdLoc.longitude),
    });
  }

  let claimedInvite: SignupInvite | null = null;
  if (options?.publicSignup && provisioned && options?.inviteId) {
    const invSnap = await getDoc(
      doc(targetDb, 'signup_invites', options.inviteId),
    );
    if (!invSnap.exists()) {
      await provisioned.user.delete().catch(() => {});
      await signOut(provisioned.secondaryAuth).catch(() => {});
      if (provisioned.secondaryApp) {
        await terminate(provisioned.secondaryDb).catch(() => {});
        await deleteApp(provisioned.secondaryApp).catch(() => {});
      }
      throw new Error('This signup invitation link does not exist.');
    }
    const inv = invSnap.data() as SignupInvite;
    if (
      !inv.active ||
      inv.role !== 'agent' ||
      (inv.maxUses > 0 && inv.usedCount >= inv.maxUses)
    ) {
      await provisioned.user.delete().catch(() => {});
      await signOut(provisioned.secondaryAuth).catch(() => {});
      if (provisioned.secondaryApp) {
        await terminate(provisioned.secondaryDb).catch(() => {});
        await deleteApp(provisioned.secondaryApp).catch(() => {});
      }
      throw new Error(
        'This signup invitation link is no longer active or has reached its usage limit.',
      );
    }
    claimedInvite = inv;
  }

  let currentWritePath = `agents/${agentId}`;
  try {
    // Commit 1: User profile + invite claim (when publicSignup) + core agent record
    if (options?.publicSignup && provisioned) {
      currentWritePath = `users/${provisioned.user.uid}`;
      await setDoc(doc(targetDb, 'users', provisioned.user.uid), {
        uid: provisioned.user.uid,
        email: provisioned.credentials.authEmail,
        displayName: sanitizeStr(fullName, 120),
        role: 'agent',
        teamLeaderName: '',
        linkedAgentId: agentId,
        ...(claimedInvite ? { inviteId: claimedInvite.inviteId } : {}),
        accountStatus: 'active' as UserAccountStatus,
        hasSignedIn: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (claimedInvite) {
        currentWritePath = `signup_invites/${claimedInvite.inviteId}`;
        const nextUsed = claimedInvite.usedCount + 1;
        const nextActive =
          claimedInvite.maxUses > 0 && nextUsed >= claimedInvite.maxUses
            ? false
            : true;
        await updateDoc(
          doc(targetDb, 'signup_invites', claimedInvite.inviteId),
          {
            usedCount: nextUsed,
            lastUsedByUid: provisioned.user.uid,
            lastUsedAt: serverTimestamp(),
            active: nextActive,
            updatedAt: serverTimestamp(),
          },
        );
      }

      currentWritePath = `agents/${agentId}`;
      await setDoc(doc(targetDb, 'agents', agentId), agentPayload);
    } else {
      const coreBatch = writeBatch(targetDb);
      coreBatch.set(doc(targetDb, 'agents', agentId), agentPayload);
      if (
        options?.selfSignup &&
        !options?.publicSignup &&
        actor.role === 'agent'
      ) {
        coreBatch.update(doc(targetDb, 'users', actor.uid), {
          linkedAgentId: agentId,
          updatedAt: serverTimestamp(),
        });
      }
      await coreBatch.commit();
    }

    // If staff created this agent, register the newly provisioned portal login doc on secondaryDb
    if (!options?.publicSignup && provisioned) {
      currentWritePath = `users/${provisioned.user.uid}`;
      await setDoc(doc(provisioned.secondaryDb, 'users', provisioned.user.uid), {
        uid: provisioned.user.uid,
        email: provisioned.credentials.authEmail,
        displayName: sanitizeStr(fullName, 120),
        role: 'agent',
        teamLeaderName: '',
        linkedAgentId: agentId,
        accountStatus: 'active' as UserAccountStatus,
        hasSignedIn: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Commit 2: Compliance documents (chunked at 3 docs max per batch so rule lookups stay well under 20)
    for (let i = 0; i < docWrites.length; i += 3) {
      const chunk = docWrites.slice(i, i + 3);
      currentWritePath = `agent_documents/${chunk[0].id}`;
      const docsBatch = writeBatch(targetDb);
      for (const entry of chunk) {
        docsBatch.set(doc(targetDb, 'agent_documents', entry.id), entry.payload);
      }
      await docsBatch.commit();
    }

    // Commit 3: Bank uniqueness index + initial confirmation + audit log (<= 3 docs)
    currentWritePath = `monthly_confirmations/${confirmationId}`;
    const ledgerBatch = writeBatch(targetDb);
    if (dupCheck.bankKey) {
      ledgerBatch.set(doc(targetDb, 'bank_registry', dupCheck.bankKey), {
        bankKey: dupCheck.bankKey,
        agentId,
        ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    ledgerBatch.set(
      doc(targetDb, 'monthly_confirmations', confirmationId),
      confirmationPayload,
    );
    ledgerBatch.set(doc(targetDb, 'audit_logs', logId), {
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
      isLateAfterCutoff: false,
      summary: sanitizeStr(
        options?.publicSignup
          ? `${fullName} submitted onboarding registration for ${agentPayload.cerebusAgentCode} via public signup link.`
          : `${actor.displayName} onboarded agent ${agentPayload.cerebusAgentCode} (${fullName}).`,
        FIELD_LIMITS.summary,
      ),
      changes: changes.slice(0, 30),
    });
    await ledgerBatch.commit();

    return {
      agentId,
      credentials: provisioned?.credentials ?? null,
    };
  } catch (error) {
    const activeAuthForError =
      options?.publicSignup && provisioned ? provisioned.secondaryAuth : auth;
    try {
      return handleFirestoreError(
        error,
        OperationType.WRITE,
        currentWritePath,
        activeAuthForError,
      );
    } finally {
      if (provisioned) {
        await provisioned.user.delete().catch(() => {});
      }
    }
  } finally {
    if (provisioned) {
      await signOut(provisioned.secondaryAuth).catch(() => {});
      if (provisioned.secondaryApp) {
        await terminate(provisioned.secondaryDb).catch(() => {});
        await deleteApp(provisioned.secondaryApp).catch(() => {});
      }
    }
  }
}

export async function updateAgentPersonalInfoAndDocs(
  existingAgent: AgentRecord,
  updates: Partial<AgentFormInput>,
  actor: UserAccount,
): Promise<void> {
  const batch = writeBatch(db);
  const agentRef = doc(db, 'agents', existingAgent.agentId);

  const nextPersonal: Record<string, unknown> = {
    geographicArea: sanitizeStr(
      updates.geographicArea ?? existingAgent.geographicArea,
      FIELD_LIMITS.geographicArea,
    ),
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
    nationality: sanitizeStr(
      updates.nationality ?? existingAgent.nationality,
      FIELD_LIMITS.nationality,
    ),
    idDocumentType: updates.idDocumentType ?? existingAgent.idDocumentType,
    idPassportNumber: sanitizeStr(
      updates.idPassportNumber ?? existingAgent.idPassportNumber,
      FIELD_LIMITS.idPassportNumber,
    ),
    cellphoneNumber: sanitizeNoSpaces(
      updates.cellphoneNumber ?? existingAgent.cellphoneNumber,
      FIELD_LIMITS.phone,
    ),
    whatsappNumber: sanitizeNoSpaces(
      updates.whatsappNumber ?? existingAgent.whatsappNumber,
      FIELD_LIMITS.phone,
    ),
    email: sanitizeNoSpaces(
      (updates.email ?? existingAgent.email).toLowerCase(),
      FIELD_LIMITS.email,
    ),
    tShirtStyle: updates.tShirtStyle ?? existingAgent.tShirtStyle,
    tShirtSize: updates.tShirtSize ?? existingAgent.tShirtSize,
    yourComments: sanitizeStr(
      updates.yourComments ?? existingAgent.yourComments,
      FIELD_LIMITS.yourComments,
    ),
  };

  if (isAdminOrSuper(actor.role)) {
    const nextTl = sanitizeStr(
      updates.cerebusTeamLeader ?? existingAgent.cerebusTeamLeader,
      FIELD_LIMITS.cerebusTeamLeader,
    );
    const nextFullName = getAgentFullName({
      firstName: String(nextPersonal.firstName || existingAgent.firstName),
      middleNames: String(nextPersonal.middleNames ?? existingAgent.middleNames),
      surname: String(nextPersonal.surname || existingAgent.surname),
    })
      .trim()
      .toLowerCase();
    const matchingOfficialTl = OFFICIAL_TEAM_LEADERS.find(
      (tl) => tl.toLowerCase() === nextFullName,
    );
    if (
      matchingOfficialTl &&
      nextTl.toLowerCase() !== matchingOfficialTl.toLowerCase()
    ) {
      throw new Error('A team leader cannot belong to another team leader.');
    }

    nextPersonal.emailAddress = sanitizeNoSpaces(
      (updates.emailAddress ?? existingAgent.emailAddress).toLowerCase(),
      FIELD_LIMITS.email,
    );
    nextPersonal.cerebusAgentCode = sanitizeStr(
      (updates.cerebusAgentCode ?? existingAgent.cerebusAgentCode).toUpperCase(),
      FIELD_LIMITS.cerebusAgentCode,
    );
    nextPersonal.cerebusTeamLeader = nextTl;
    nextPersonal.status = updates.status ?? existingAgent.status;
  } else if (actor.role === 'team_leader') {
    nextPersonal.status = updates.status ?? existingAgent.status;
  }

  const changes = buildFieldDiffs(
    existingAgent as unknown as Record<string, unknown>,
    nextPersonal,
    PERSONAL_FIELD_LABELS,
  );

  const locationFields = buildLocationFields(updates);
  const nextLoc = extractAgentLocation(locationFields as LocationInputSource);
  if (nextLoc) {
    const prevLoc = extractAgentLocation(existingAgent);
    const prevCoords = prevLoc
      ? formatCoordinates(prevLoc.latitude, prevLoc.longitude)
      : '';
    const nextCoords = formatCoordinates(nextLoc.latitude, nextLoc.longitude);
    const timestampChanged =
      String(nextLoc.capturedAt || '') !== String(prevLoc?.capturedAt || '');
    const needsLocationMapSync = !existingAgent.location;
    if (prevCoords !== nextCoords || timestampChanged || needsLocationMapSync) {
      Object.assign(nextPersonal, locationFields);
      changes.push({
        field: 'Current location (GPS)',
        previousValue: prevCoords || '(none)',
        newValue: nextCoords,
      });
    }
  }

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

  if (updates.idFile || updates.contractFile || updates.photoFile) {
    nextPersonal.docsAdminConfirmed = false;
    nextPersonal.docsAdminConfirmedByUid = '';
    nextPersonal.docsAdminConfirmedByName = '';
    nextPersonal.docsAdminConfirmedAt = '';
    nextPersonal.docsSuperConfirmed = false;
    nextPersonal.docsSuperConfirmedByUid = '';
    nextPersonal.docsSuperConfirmedByName = '';
    nextPersonal.docsSuperConfirmedAt = '';
  }

  if (actor.role === 'agent' && existingAgent.ownerUid !== actor.uid) {
    nextPersonal.ownerUid = actor.uid;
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
  location?: AgentLocation | null;
  locationLat?: number;
  locationLng?: number;
  locationAccuracy?: number;
  locationCapturedAt?: string;
}

export interface WritePermissionCheckResult {
  allowed: boolean;
  path: string;
  reason?: string;
  liveConfirmation?: MonthlyConfirmation | null;
}

const VALID_DOC_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export async function validateConfirmationWritePermission(
  agent: AgentRecord,
  cycleMonth: string,
  existingConfirmation: MonthlyConfirmation | null | undefined,
  actor: UserAccount,
): Promise<WritePermissionCheckResult> {
  const confirmationId = `${agent.agentId}_${cycleMonth}`;
  const path = `monthly_confirmations/${confirmationId}`;
  const currentUser = auth.currentUser;

  if (!currentUser || currentUser.uid !== actor.uid) {
    return {
      allowed: false,
      path,
      reason: 'Your session has expired. Please sign in again before confirming.',
    };
  }

  if (
    !VALID_DOC_ID_REGEX.test(agent.agentId) ||
    !/^\d{6}$/.test(cycleMonth) ||
    !VALID_DOC_ID_REGEX.test(confirmationId) ||
    confirmationId.length > 140
  ) {
    return {
      allowed: false,
      path,
      reason: 'Invalid agent or cycle path identifier.',
    };
  }

  let liveAgent: AgentRecord;
  try {
    const agentSnap = await getDoc(doc(db, 'agents', agent.agentId));
    if (!agentSnap.exists()) {
      return {
        allowed: false,
        path: `agents/${agent.agentId}`,
        reason: 'This agent dossier no longer exists in the ledger.',
      };
    }
    liveAgent = agentSnap.data() as AgentRecord;
  } catch {
    return {
      allowed: false,
      path: `agents/${agent.agentId}`,
      reason: 'You are not authorized to access or update this agent record.',
    };
  }

  if (actor.role === 'agent') {
    const verifiedEmailMatch =
      Boolean(currentUser.emailVerified) &&
      Boolean(currentUser.email) &&
      liveAgent.emailAddress.toLowerCase() === currentUser.email!.toLowerCase();
    const ownsAgent = liveAgent.ownerUid === actor.uid || verifiedEmailMatch;
    if (!ownsAgent) {
      return {
        allowed: false,
        path,
        reason:
          'Your signed-in account is not linked as the owner of this agent dossier.',
      };
    }
  }

  let liveConfirmation: MonthlyConfirmation | null = existingConfirmation ?? null;
  try {
    const confSnap = await getDoc(doc(db, 'monthly_confirmations', confirmationId));
    liveConfirmation = confSnap.exists()
      ? (confSnap.data() as MonthlyConfirmation)
      : null;
  } catch {
    return {
      allowed: false,
      path,
      reason: `You do not have write permission for ${path}.`,
    };
  }

  if (
    liveConfirmation?.verificationStatus === 'verified' &&
    actor.role === 'agent'
  ) {
    return {
      allowed: false,
      path,
      liveConfirmation,
      reason: 'Banking details are already verified and cannot be modified by an agent.',
    };
  }

  return {
    allowed: true,
    path,
    liveConfirmation,
  };
}

export async function submitMonthlyBankConfirmation(
  payload: MonthlyBankingSubmission,
  actor: UserAccount,
): Promise<void> {
  const { agent, cycleMonth, actionKind, existingConfirmation } = payload;
  const confirmationId = `${agent.agentId}_${cycleMonth}`;
  const confirmationRef = doc(db, 'monthly_confirmations', confirmationId);

  const permCheck = await validateConfirmationWritePermission(
    agent,
    cycleMonth,
    existingConfirmation,
    actor,
  );
  if (!permCheck.allowed) {
    throw new Error(
      permCheck.reason ||
        `You are not authorized to write to ${permCheck.path}.`,
    );
  }

  const resolvedExisting = permCheck.liveConfirmation ?? null;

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

  const dupCheck = await checkDuplicateBankDetails(
    nextBank.bankNameAndCode,
    nextBank.accountNumber,
    {
      excludeAgentId: agent.agentId,
      actorRole: actor.role,
      teamLeaderName: actor.teamLeaderName,
      includeCollectionScan:
        isAdminOrSuper(actor.role) || actor.role === 'team_leader',
    },
  );
  if (dupCheck.isDuplicate) {
    throw new Error(
      dupCheck.reason ||
        'Duplicate bank details detected: this account number is already registered in the added banks.',
    );
  }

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
      field: 'Upload bank proof',
      previousValue: resolvedExisting?.bankDocName || '(none)',
      newValue: bankDocName,
    });
  }

  const verificationStatus: VerificationStatus = 'confirmed';

  const previousBankSummary =
    bankDiffs.some((d) => !d.field.startsWith('Upload bank'))
      ? sanitizeStr(
          `${agent.bankNameAndCode} · ${agent.accountType} · ${agent.accountNumber}`,
          240,
        )
      : resolvedExisting?.previousBankSummary || '';

  const locationFields = buildLocationFields(payload);
  const nextConfLoc = extractAgentLocation(
    locationFields as LocationInputSource,
  );
  const hasLocationCapture = nextConfLoc !== null;

  if (resolvedExisting) {
    batch.update(confirmationRef, {
      ownerUid: resolvedOwnerUid,
      actionKind: actualActionKind,
      isLateAfterCutoff: false,
      ...nextBank,
      previousBankSummary,
      bankDocId,
      bankDocName,
      verificationStatus,
      submittedByUid: actor.uid,
      submittedByName: actorDisplayName,
      adminConfirmed: false,
      adminConfirmedByUid: '',
      adminConfirmedByName: '',
      adminConfirmedAt: '',
      superConfirmed: false,
      superConfirmedByUid: '',
      superConfirmedByName: '',
      superConfirmedAt: '',
      ...locationFields,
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
      isLateAfterCutoff: false,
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
      adminConfirmed: false,
      adminConfirmedByUid: '',
      adminConfirmedByName: '',
      adminConfirmedAt: '',
      superConfirmed: false,
      superConfirmedByUid: '',
      superConfirmedByName: '',
      superConfirmedAt: '',
      ...locationFields,
    });
  }

  // Only update master agent record when banking fields, latest bank proof, location, or ownerUid changed
  const needsOwnerSync = actor.role === 'agent' && agent.ownerUid !== actor.uid;
  const hasBankingValueChanges =
    nextBank.bankNameAndCode !== agent.bankNameAndCode ||
    nextBank.accountHolderName !== agent.accountHolderName ||
    nextBank.accountType !== agent.accountType ||
    nextBank.accountNumber !== agent.accountNumber;
  const prevAgentLoc = extractAgentLocation(agent);
  const hasLocationChange =
    hasLocationCapture &&
    nextConfLoc !== null &&
    ((prevAgentLoc
      ? formatCoordinates(prevAgentLoc.latitude, prevAgentLoc.longitude)
      : '') !==
      formatCoordinates(nextConfLoc.latitude, nextConfLoc.longitude) ||
      String(nextConfLoc.capturedAt || '') !==
        String(prevAgentLoc?.capturedAt || '') ||
      !agent.location);

  if (
    hasBankingValueChanges ||
    payload.bankFile ||
    needsOwnerSync ||
    hasLocationChange
  ) {
    const agentUpdate: Record<string, unknown> = {
      ...nextBank,
      ...locationFields,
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

  if (dupCheck.bankKey) {
    const oldBankKey =
      normalizeAccountNumber(agent.accountNumber).length >= 4
        ? await computeBankRegistryKey(agent.accountNumber)
        : '';

    const newRegSnap = await getDoc(doc(db, 'bank_registry', dupCheck.bankKey));
    if (!newRegSnap.exists()) {
      batch.set(doc(db, 'bank_registry', dupCheck.bankKey), {
        bankKey: dupCheck.bankKey,
        agentId: agent.agentId,
        ownerUid: resolvedOwnerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (oldBankKey && oldBankKey !== dupCheck.bankKey) {
      const oldRegSnap = await getDoc(doc(db, 'bank_registry', oldBankKey));
      if (
        oldRegSnap.exists() &&
        (oldRegSnap.data() as { agentId?: string }).agentId === agent.agentId
      ) {
        batch.delete(doc(db, 'bank_registry', oldBankKey));
      }
    }
  }

  const auditChanges: AuditChangeItem[] =
    bankDiffs.length > 0
      ? bankDiffs
      : [
          {
            field: 'Banking Attestation',
            previousValue: resolvedExisting?.verificationStatus || 'pending',
            newValue: `Confirmed existing (${nextBank.bankNameAndCode} · ${nextBank.accountNumber})`,
          },
        ];

  if (hasLocationChange && nextConfLoc) {
    auditChanges.push({
      field: 'Current location (GPS)',
      previousValue: prevAgentLoc
        ? formatCoordinates(prevAgentLoc.latitude, prevAgentLoc.longitude)
        : '(none)',
      newValue: formatCoordinates(nextConfLoc.latitude, nextConfLoc.longitude),
    });
  }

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
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      actualActionKind === 'updated_banking'
        ? `${actorDisplayName} updated banking details for ${agent.cerebusAgentCode}.`
        : `${actorDisplayName} confirmed existing banking details for ${agent.cerebusAgentCode}.`,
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

export async function verifyAgentDocumentsByAdmin(
  agent: AgentRecord,
  notes: string,
  actor: UserAccount,
): Promise<void> {
  if (!isAdminOrSuper(actor.role)) {
    throw new Error(
      'Only an Admin or Super User can verify and confirm Admin agent documents.',
    );
  }
  const hasAnyDoc = Boolean(
    agent.idDocId ||
      agent.contractDocId ||
      agent.photoDocId ||
      agent.latestBankDocId,
  );
  if (!hasAnyDoc) {
    throw new Error(
      'This agent has no uploaded compliance documents on file to verify.',
    );
  }

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const cleanNotes = sanitizeStr(notes, FIELD_LIMITS.reviewerNotes);
  const actorName = sanitizeStr(actor.displayName, 120);
  const actingAsSuper = isSuperUser(actor.role);
  const confirmedByLabel = sanitizeStr(
    actingAsSuper ? `${actor.displayName} (Super User)` : actor.displayName,
    120,
  );

  batch.update(doc(db, 'agents', agent.agentId), {
    docsAdminConfirmed: true,
    docsAdminConfirmedByUid: actor.uid,
    docsAdminConfirmedByName: confirmedByLabel,
    docsAdminConfirmedAt: nowIso,
    docsSuperConfirmed: false,
    docsSuperConfirmedByUid: '',
    docsSuperConfirmedByName: '',
    docsSuperConfirmedAt: '',
    docsVerificationNotes: cleanNotes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName,
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: sanitizeStr(getAgentFullName(agent), 200),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_admin_verified' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      actingAsSuper
        ? `Super User ${actor.displayName} verified and confirmed Admin compliance documents on behalf of Admin for ${agent.cerebusAgentCode}. Ready for Super User confirmation.`
        : `Admin ${actor.displayName} verified and confirmed compliance documents for ${agent.cerebusAgentCode}. Ready for Super User confirmation.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Admin document verification',
        previousValue: agent.docsAdminConfirmed ? 'Confirmed' : 'Not Confirmed',
        newValue: actingAsSuper
          ? 'Confirmed (Super User on behalf of Admin)'
          : 'Confirmed',
      },
      ...(cleanNotes
        ? [
            {
              field: 'Document review notes',
              previousValue: agent.docsVerificationNotes || '(none)',
              newValue: cleanNotes,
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
      `agents/${agent.agentId}`,
    );
  }
}

export async function confirmAgentDocumentsBySuperUser(
  agent: AgentRecord,
  notes: string,
  actor: UserAccount,
): Promise<void> {
  if (!isSuperUser(actor.role)) {
    throw new Error(
      'Only a Super User can perform final confirmation of agent documents.',
    );
  }
  if (agent.docsAdminConfirmed !== true) {
    throw new Error(
      'Admin must verify and confirm this agent’s documents before Super User can confirm them.',
    );
  }

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const cleanNotes = sanitizeStr(
    notes || agent.docsVerificationNotes || '',
    FIELD_LIMITS.reviewerNotes,
  );
  const actorName = sanitizeStr(actor.displayName, 120);

  batch.update(doc(db, 'agents', agent.agentId), {
    docsAdminConfirmed: true,
    docsSuperConfirmed: true,
    docsSuperConfirmedByUid: actor.uid,
    docsSuperConfirmedByName: actorName,
    docsSuperConfirmedAt: nowIso,
    docsVerificationNotes: cleanNotes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName,
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: sanitizeStr(getAgentFullName(agent), 200),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_super_confirmed' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `Super User ${actor.displayName} gave final confirmation for ${agent.cerebusAgentCode} compliance documents.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Super User document confirmation',
        previousValue: agent.docsSuperConfirmed ? 'Confirmed' : 'Not Confirmed',
        newValue: 'Confirmed',
      },
      ...(cleanNotes
        ? [
            {
              field: 'Document review notes',
              previousValue: agent.docsVerificationNotes || '(none)',
              newValue: cleanNotes,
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
      `agents/${agent.agentId}`,
    );
  }
}

export async function resetAgentDocumentsVerification(
  agent: AgentRecord,
  notes: string,
  actor: UserAccount,
): Promise<void> {
  if (!isAdminOrSuper(actor.role)) {
    throw new Error(
      'Only Admins and Super Users can reset document verification status.',
    );
  }
  const cleanNotes = sanitizeStr(notes, FIELD_LIMITS.reviewerNotes);
  if (!cleanNotes) {
    throw new Error(
      'Please provide a reason note before resetting document verification.',
    );
  }

  const batch = writeBatch(db);
  const actorName = sanitizeStr(actor.displayName, 120);

  batch.update(doc(db, 'agents', agent.agentId), {
    docsAdminConfirmed: false,
    docsAdminConfirmedByUid: '',
    docsAdminConfirmedByName: '',
    docsAdminConfirmedAt: '',
    docsSuperConfirmed: false,
    docsSuperConfirmedByUid: '',
    docsSuperConfirmedByName: '',
    docsSuperConfirmedAt: '',
    docsVerificationNotes: cleanNotes,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName,
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: agent.agentId,
    ownerUid: agent.ownerUid,
    emailAddress: agent.emailAddress,
    agentCode: agent.cerebusAgentCode,
    agentName: sanitizeStr(getAgentFullName(agent), 200),
    cerebusTeamLeader: agent.cerebusTeamLeader,
    actionType: 'documents_verification_reset' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} reset document confirmation flags for ${agent.cerebusAgentCode}: ${cleanNotes}`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Admin document verification',
        previousValue: agent.docsAdminConfirmed ? 'Confirmed' : 'Not Confirmed',
        newValue: 'Not Confirmed',
      },
      {
        field: 'Super User document confirmation',
        previousValue: agent.docsSuperConfirmed ? 'Confirmed' : 'Not Confirmed',
        newValue: 'Not Confirmed',
      },
      {
        field: 'Document review notes',
        previousValue: agent.docsVerificationNotes || '(none)',
        newValue: cleanNotes,
      },
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `agents/${agent.agentId}`,
    );
  }
}

export async function verifyOrRejectMonthlyPayment(
  confirmation: MonthlyConfirmation,
  decision: 'admin_verified' | 'verified' | 'rejected',
  reviewerNotes: string,
  actor: UserAccount,
): Promise<void> {
  if (decision === 'admin_verified' && actor.role !== 'admin') {
    throw new Error(
      'Only an Admin can verify and confirm banking documents before Super User confirmation.',
    );
  }
  if (decision === 'verified') {
    if (!isSuperUser(actor.role)) {
      throw new Error(
        'Only a Super User can give final confirmation after Admin verification.',
      );
    }
    const isAdminConfirmed =
      confirmation.verificationStatus === 'admin_verified' ||
      confirmation.adminConfirmed === true;
    if (!isAdminConfirmed) {
      throw new Error(
        'Admin must verify and confirm this agent’s banking documents before Super User can confirm them.',
      );
    }
  }

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const notes = sanitizeStr(reviewerNotes, FIELD_LIMITS.reviewerNotes);
  const actorName = sanitizeStr(actor.displayName, 120);

  const updateFields: Record<string, unknown> = {
    verificationStatus: decision,
    verifiedByUid: actor.uid,
    verifiedByName: actorName,
    verifiedAt: nowIso,
    reviewerNotes: notes,
    updatedAt: serverTimestamp(),
  };

  if (decision === 'admin_verified') {
    updateFields.adminConfirmed = true;
    updateFields.adminConfirmedByUid = actor.uid;
    updateFields.adminConfirmedByName = actorName;
    updateFields.adminConfirmedAt = nowIso;
    updateFields.superConfirmed = false;
    updateFields.superConfirmedByUid = '';
    updateFields.superConfirmedByName = '';
    updateFields.superConfirmedAt = '';
  } else if (decision === 'verified') {
    updateFields.adminConfirmed = true;
    updateFields.superConfirmed = true;
    updateFields.superConfirmedByUid = actor.uid;
    updateFields.superConfirmedByName = actorName;
    updateFields.superConfirmedAt = nowIso;
  } else {
    updateFields.adminConfirmed = false;
    updateFields.adminConfirmedByUid = '';
    updateFields.adminConfirmedByName = '';
    updateFields.adminConfirmedAt = '';
    updateFields.superConfirmed = false;
    updateFields.superConfirmedByUid = '';
    updateFields.superConfirmedByName = '';
    updateFields.superConfirmedAt = '';
  }

  batch.update(
    doc(db, 'monthly_confirmations', confirmation.confirmationId),
    updateFields,
  );

  const actionType: AuditActionType =
    decision === 'admin_verified'
      ? 'payment_admin_verified'
      : decision === 'verified'
        ? 'payment_verified'
        : 'payment_rejected';

  const summary =
    decision === 'admin_verified'
      ? `Admin ${actor.displayName} verified and confirmed banking documents for ${confirmation.agentCode}.`
      : decision === 'verified'
        ? `Super User ${actor.displayName} confirmed banking details for ${confirmation.agentCode}.`
        : `${actor.displayName} flagged ${confirmation.agentCode} for banking correction: ${notes || 'Details require update'}.`;

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: actor.uid,
    actorName,
    actorEmail: sanitizeStr(actor.email, FIELD_LIMITS.email),
    actorRole: actor.role,
    agentId: confirmation.agentId,
    ownerUid: confirmation.ownerUid,
    emailAddress: confirmation.emailAddress,
    agentCode: confirmation.agentCode,
    agentName: confirmation.agentName,
    cerebusTeamLeader: confirmation.cerebusTeamLeader,
    actionType,
    cycleMonth: confirmation.cycleMonth,
    isLateAfterCutoff: false,
    summary: sanitizeStr(summary, FIELD_LIMITS.summary),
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
  notesByConf: Record<string, string> = {},
): Promise<number> {
  const actorIsSuper = isSuperUser(actor.role);
  const actorIsAdmin = actor.role === 'admin';

  if (!actorIsSuper && !actorIsAdmin) {
    throw new Error(
      'Only Admins and Super Users can batch confirm banking records.',
    );
  }

  const eligible = Array.from(
    new Map(
      confirmations
        .filter((c) => {
          if (actorIsAdmin) {
            return (
              c.verificationStatus !== 'admin_verified' &&
              c.verificationStatus !== 'verified'
            );
          }
          return (
            c.verificationStatus === 'admin_verified' ||
            c.adminConfirmed === true
          ) && c.verificationStatus !== 'verified';
        })
        .map((c) => [c.confirmationId, c]),
    ).values(),
  );

  if (eligible.length === 0) {
    if (actorIsSuper) {
      throw new Error(
        'No selected records are Admin-verified yet. Admin must verify and confirm documents before Super User can confirm them.',
      );
    }
    return 0;
  }

  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const actorName = sanitizeStr(actor.displayName, 120);
  const actorEmail = sanitizeStr(actor.email, FIELD_LIMITS.email);
  const nextStatus: VerificationStatus = actorIsAdmin
    ? 'admin_verified'
    : 'verified';
  const actionType: AuditActionType = actorIsAdmin
    ? 'payment_admin_verified'
    : 'payment_verified';

  // 2 Firestore writes per confirmation (update confirmation + create audit log); chunk at 4 (8 ops <= 20 rule lookup limit)
  const CHUNK_SIZE = 4;
  for (let i = 0; i < eligible.length; i += CHUNK_SIZE) {
    const chunk = eligible.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const confirmation of chunk) {
      const rawNote =
        notesByConf[confirmation.confirmationId] ??
        confirmation.reviewerNotes ??
        '';
      const notes = sanitizeStr(rawNote.trim(), FIELD_LIMITS.reviewerNotes);

      const updateFields: Record<string, unknown> = {
        verificationStatus: nextStatus,
        verifiedByUid: actor.uid,
        verifiedByName: actorName,
        verifiedAt: nowIso,
        reviewerNotes: notes,
        updatedAt: serverTimestamp(),
      };

      if (actorIsAdmin) {
        updateFields.adminConfirmed = true;
        updateFields.adminConfirmedByUid = actor.uid;
        updateFields.adminConfirmedByName = actorName;
        updateFields.adminConfirmedAt = nowIso;
        updateFields.superConfirmed = false;
        updateFields.superConfirmedByUid = '';
        updateFields.superConfirmedByName = '';
        updateFields.superConfirmedAt = '';
      } else {
        updateFields.adminConfirmed = true;
        updateFields.superConfirmed = true;
        updateFields.superConfirmedByUid = actor.uid;
        updateFields.superConfirmedByName = actorName;
        updateFields.superConfirmedAt = nowIso;
      }

      batch.update(
        doc(db, 'monthly_confirmations', confirmation.confirmationId),
        updateFields,
      );

      const logId = makeId('log');
      batch.set(doc(db, 'audit_logs', logId), {
        logId,
        timestamp: serverTimestamp(),
        actorUid: actor.uid,
        actorName,
        actorEmail,
        actorRole: actor.role,
        agentId: confirmation.agentId,
        ownerUid: confirmation.ownerUid,
        emailAddress: confirmation.emailAddress,
        agentCode: confirmation.agentCode,
        agentName: confirmation.agentName,
        cerebusTeamLeader: confirmation.cerebusTeamLeader,
        actionType,
        cycleMonth: confirmation.cycleMonth,
        isLateAfterCutoff: false,
        summary: sanitizeStr(
          actorIsAdmin
            ? `Admin ${actor.displayName} batch-verified banking documents for ${confirmation.agentCode}.`
            : `Super User ${actor.displayName} batch-confirmed banking details for ${confirmation.agentCode}.`,
          FIELD_LIMITS.summary,
        ),
        changes: [
          {
            field: 'Verification status',
            previousValue: confirmation.verificationStatus,
            newValue: nextStatus,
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
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `monthly_confirmations/${chunk[0]?.confirmationId || 'batch'}`,
      );
    }
  }

  return eligible.length;
}

export async function updateUserRole(
  targetUser: UserAccount,
  role: UserRole,
  teamLeaderName: string,
  actor: UserAccount,
): Promise<void> {
  if (!isAdminOrSuper(actor.role)) {
    throw new Error('Only Super Users and Administrators can update user roles.');
  }
  if (
    isPrimarySuperUserAccount(targetUser) &&
    role !== 'super_user'
  ) {
    throw new Error(
      `${BOOTSTRAPPED_SUPER_USER_NAME} (${BOOTSTRAPPED_ADMIN_EMAIL}) is the primary Super User and cannot be demoted.`,
    );
  }
  if (
    !isSuperUser(actor.role) &&
    (isAdminOrSuper(targetUser.role) || isAdminOrSuper(role))
  ) {
    throw new Error(
      'Only a Super User can assign, modify, or revoke Admin and Super User roles.',
    );
  }

  const normalizedTeamLeader =
    role === 'team_leader' && teamLeaderName.trim()
      ? sanitizeStr(teamLeaderName, 120)
      : '';

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    role,
    teamLeaderName: normalizedTeamLeader,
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
    cerebusTeamLeader: sanitizeStr(normalizedTeamLeader || 'Operations', 120),
    actionType: 'role_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} set ${targetUser.email} role to ${role}${normalizedTeamLeader ? ` (${normalizedTeamLeader})` : ''}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Access role',
        previousValue: targetUser.role,
        newValue: role,
      },
      ...(normalizedTeamLeader !== (targetUser.teamLeaderName || '')
        ? [
            {
              field: 'Assigned team leader',
              previousValue: targetUser.teamLeaderName || '(none)',
              newValue: normalizedTeamLeader || '(none)',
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

function assertMutableTargetUser(targetUser: UserAccount, actor: UserAccount) {
  if (!isAdminOrSuper(actor.role)) {
    throw new Error('Only Super Users and Administrators can manage user accounts.');
  }
  if (targetUser.uid === actor.uid) {
    throw new Error('You cannot disable, archive, or delete your own active account.');
  }
  if (isPrimarySuperUserAccount(targetUser)) {
    throw new Error('The primary Super User account is protected.');
  }
  if (isAdminOrSuper(targetUser.role) && !isSuperUser(actor.role)) {
    throw new Error(
      'Only a Super User can disable, archive, or delete Administrator accounts.',
    );
  }
}

export async function updateUserAccountStatus(
  targetUser: UserAccount,
  nextStatus: UserAccountStatus,
  actor: UserAccount,
): Promise<void> {
  assertMutableTargetUser(targetUser, actor);
  const previousStatus: UserAccountStatus = targetUser.accountStatus || 'active';
  if (previousStatus === nextStatus) return;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    accountStatus: nextStatus,
    updatedAt: serverTimestamp(),
  });

  const actionLabel =
    nextStatus === 'disabled'
      ? 'disabled'
      : nextStatus === 'archived'
        ? 'archived'
        : 'restored to active';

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
    cerebusTeamLeader: sanitizeStr(
      targetUser.teamLeaderName || 'Operations',
      120,
    ),
    actionType: 'user_status_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} ${actionLabel} user account ${targetUser.email}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Account status',
        previousValue: previousStatus,
        newValue: nextStatus,
      },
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

export async function deleteUserAccount(
  targetUser: UserAccount,
  actor: UserAccount,
): Promise<void> {
  if (!isSuperUser(actor.role)) {
    throw new Error('Only a Super User can permanently delete user accounts.');
  }
  assertMutableTargetUser(targetUser, actor);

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
    cerebusTeamLeader: sanitizeStr(
      targetUser.teamLeaderName || 'Operations',
      120,
    ),
    actionType: 'user_status_updated' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${actor.displayName} deleted user account ${targetUser.email} (${targetUser.role}).`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'User account',
        previousValue: `${targetUser.email} (${targetUser.accountStatus || 'active'})`,
        newValue: 'deleted',
      },
    ],
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `users/${targetUser.uid}`,
    );
  }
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

async function deleteRefsInChunks(
  refs: DocumentReference[],
  errorPath: string,
): Promise<void> {
  const CHUNK_SIZE = 200;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const chunk = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, errorPath);
    }
  }
}

export async function removeSingleAgent(
  agent: AgentRecord,
  actor: UserAccount,
): Promise<void> {
  if (!isSuperUser(actor.role)) {
    throw new Error('Only a Super User can permanently remove an agent.');
  }

  const [bankSnap, docsSnap, confsSnap, logsSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'bank_registry'),
        where('agentId', '==', agent.agentId),
      ),
    ),
    getDocs(
      query(
        collection(db, 'agent_documents'),
        where('agentId', '==', agent.agentId),
      ),
    ),
    getDocs(
      query(
        collection(db, 'monthly_confirmations'),
        where('agentId', '==', agent.agentId),
      ),
    ),
    getDocs(
      query(
        collection(db, 'audit_logs'),
        where('agentId', '==', agent.agentId),
      ),
    ),
  ]);

  const refs: DocumentReference[] = [
    ...bankSnap.docs.map((d) => d.ref),
    ...docsSnap.docs.map((d) => d.ref),
    ...confsSnap.docs.map((d) => d.ref),
    ...logsSnap.docs.map((d) => d.ref),
    doc(db, 'agents', agent.agentId),
  ];

  if (
    agent.ownerUid &&
    agent.ownerUid !== 'public_signup' &&
    agent.ownerUid !== actor.uid
  ) {
    const ownerSnap = await getDoc(doc(db, 'users', agent.ownerUid));
    if (ownerSnap.exists()) {
      const ownerData = ownerSnap.data() as UserAccount;
      if (
        ownerData.role === 'agent' &&
        !isPrimarySuperUserAccount(ownerData)
      ) {
        refs.push(ownerSnap.ref);
      }
    }
  }

  await deleteRefsInChunks(refs, `agents/${agent.agentId}`);
}

export interface RemoveAllAgentsResult {
  removedAgents: number;
  removedConfirmations: number;
  removedDocs: number;
  removedAgentUsers: number;
}

export async function removeAllAgents(
  actor: UserAccount,
): Promise<RemoveAllAgentsResult> {
  if (!isSuperUser(actor.role)) {
    throw new Error('Only a Super User can remove all agents.');
  }

  const [bankSnap, docsSnap, confsSnap, logsSnap, agentsSnap, agentUsersSnap] =
    await Promise.all([
      getDocs(collection(db, 'bank_registry')),
      getDocs(collection(db, 'agent_documents')),
      getDocs(collection(db, 'monthly_confirmations')),
      getDocs(collection(db, 'audit_logs')),
      getDocs(collection(db, 'agents')),
      getDocs(query(collection(db, 'users'), where('role', '==', 'agent'))),
    ]);

  const agentLogRefs = logsSnap.docs
    .filter((d) => {
      const data = d.data() as { agentId?: string };
      return data.agentId && data.agentId !== 'system_access';
    })
    .map((d) => d.ref);

  const removableAgentUserRefs = agentUsersSnap.docs
    .filter((d) => {
      const u = d.data() as UserAccount;
      return (
        u.role === 'agent' &&
        u.uid !== actor.uid &&
        !isPrimarySuperUserAccount(u)
      );
    })
    .map((d) => d.ref);

  const refs: DocumentReference[] = [
    ...bankSnap.docs.map((d) => d.ref),
    ...docsSnap.docs.map((d) => d.ref),
    ...confsSnap.docs.map((d) => d.ref),
    ...agentLogRefs,
    ...agentsSnap.docs.map((d) => d.ref),
    ...removableAgentUserRefs,
  ];

  await deleteRefsInChunks(refs, 'agents/all');

  return {
    removedAgents: agentsSnap.size,
    removedConfirmations: confsSnap.size,
    removedDocs: docsSnap.size,
    removedAgentUsers: removableAgentUserRefs.length,
  };
}

function generateSecureInviteId(): string {
  const bytes = new Uint8Array(12);
  window.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `inv_${hex}`;
}

export async function createSignupInvite(
  input: {
    role: UserRole;
    teamLeaderName?: string;
    geographicArea?: string;
    label?: string;
    maxUses: number;
  },
  actor: UserAccount,
): Promise<SignupInvite> {
  if (!isAdminOrSuper(actor.role) && actor.role !== 'team_leader') {
    throw new Error('Only staff users can generate signup links.');
  }
  if (
    (input.role === 'super_user' || input.role === 'admin') &&
    !isSuperUser(actor.role)
  ) {
    throw new Error(
      'Only a Super User can create Super User or Admin signup links.',
    );
  }
  if (actor.role === 'team_leader' && input.role !== 'agent') {
    throw new Error('Team Leaders can only create Agent onboarding links.');
  }

  const cleanTeamLeader =
    input.role === 'agent'
      ? sanitizeStr(
          input.teamLeaderName || actor.teamLeaderName || '',
          120,
        )
      : '';

  const cleanArea =
    input.role === 'agent'
      ? sanitizeStr(input.geographicArea || '', FIELD_LIMITS.geographicArea)
      : '';
  const cleanLabel = sanitizeStr(input.label || '', 120);
  const safeMaxUses =
    Number.isFinite(input.maxUses) && input.maxUses >= 0
      ? Math.min(10000, Math.floor(input.maxUses))
      : 1;

  const inviteId = generateSecureInviteId();
  const payload = {
    inviteId,
    role: input.role,
    teamLeaderName: cleanTeamLeader,
    geographicArea: cleanArea,
    label: cleanLabel,
    active: true,
    maxUses: safeMaxUses,
    usedCount: 0,
    createdByUid: actor.uid,
    createdByName: sanitizeStr(actor.displayName || 'Staff', 120),
    createdByRole: actor.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'signup_invites', inviteId), payload);
    return payload as unknown as SignupInvite;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `signup_invites/${inviteId}`,
    );
  }
}

export async function fetchSignupInvite(
  inviteId: string,
): Promise<SignupInvite | null> {
  const cleanId = inviteId.trim();
  if (!cleanId || !VALID_DOC_ID_REGEX.test(cleanId)) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'signup_invites', cleanId));
    if (!snap.exists()) return null;
    return snap.data() as SignupInvite;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `signup_invites/${cleanId}`,
    );
  }
}

export async function updateSignupInviteActive(
  invite: SignupInvite,
  active: boolean,
  actor: UserAccount,
): Promise<void> {
  if (
    !isSuperUser(actor.role) &&
    !(
      actor.role === 'admin' &&
      (invite.role === 'team_leader' || invite.role === 'agent')
    ) &&
    !(invite.createdByUid === actor.uid && invite.role === 'agent')
  ) {
    throw new Error('You are not authorized to update this signup link.');
  }

  try {
    await updateDoc(doc(db, 'signup_invites', invite.inviteId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `signup_invites/${invite.inviteId}`,
    );
  }
}

export async function registerWithSignupInvite(params: {
  invite: SignupInvite;
  displayName: string;
  email: string;
  password?: string;
  method: 'password' | 'google';
}): Promise<UserAccount> {
  const freshSnap = await getDoc(
    doc(db, 'signup_invites', params.invite.inviteId),
  );
  if (!freshSnap.exists()) {
    throw new Error('This signup invitation link is no longer valid.');
  }
  const freshInvite = freshSnap.data() as SignupInvite;
  if (
    !freshInvite.active ||
    (freshInvite.maxUses > 0 && freshInvite.usedCount >= freshInvite.maxUses)
  ) {
    throw new Error(
      'This signup invitation link has expired or reached its usage limit.',
    );
  }

  let fbUser: User;
  let createdNewAuthUser = false;

  if (params.method === 'google') {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    fbUser = cred.user;
  } else {
    const cleanEmail = sanitizeNoSpaces(
      params.email.toLowerCase(),
      FIELD_LIMITS.email,
    );
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (!params.password || params.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    const cred = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      params.password,
    );
    fbUser = cred.user;
    createdNewAuthUser = true;
  }

  const resolvedEmail = sanitizeStr(
    (fbUser.email || params.email || '').toLowerCase(),
    FIELD_LIMITS.email,
  );
  const resolvedName = sanitizeStr(
    params.displayName.trim() ||
      fbUser.displayName ||
      (freshInvite.role === 'team_leader' ? freshInvite.teamLeaderName : '') ||
      (resolvedEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
        ? BOOTSTRAPPED_SUPER_USER_NAME
        : resolvedEmail.split('@')[0] || 'Cerebus User'),
    120,
  );

  if (resolvedName && fbUser.displayName !== resolvedName) {
    await updateProfile(fbUser, { displayName: resolvedName }).catch(() => {});
  }
  await fbUser.getIdToken(true);

  const userRef = doc(db, 'users', fbUser.uid);
  const userSnap = await getDoc(userRef);
  const existingUser = userSnap.exists()
    ? (userSnap.data() as UserAccount)
    : null;

  if (
    existingUser &&
    (existingUser.accountStatus === 'disabled' ||
      existingUser.accountStatus === 'archived')
  ) {
    throw new Error(
      'This user account has been disabled or archived by an administrator.',
    );
  }

  if (
    existingUser &&
    isPrimarySuperUserAccount(existingUser) &&
    freshInvite.role !== 'super_user'
  ) {
    throw new Error(
      `${BOOTSTRAPPED_SUPER_USER_NAME} is protected as Super User and cannot be downgraded via an invite link.`,
    );
  }

  const assignedTeamLeader =
    freshInvite.role === 'team_leader' ? freshInvite.teamLeaderName : '';

  const batch = writeBatch(db);
  let accountResult: UserAccount;

  if (existingUser) {
    const userPatch: Record<string, unknown> = {
      displayName: resolvedName,
      role: freshInvite.role,
      teamLeaderName: assignedTeamLeader,
      inviteId: freshInvite.inviteId,
      hasSignedIn: true,
      lastSignInAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (!existingUser.firstSignInAt) {
      userPatch.firstSignInAt = serverTimestamp();
    }
    batch.update(userRef, userPatch);
    accountResult = {
      ...existingUser,
      displayName: resolvedName,
      role: freshInvite.role,
      teamLeaderName: assignedTeamLeader,
      inviteId: freshInvite.inviteId,
      hasSignedIn: true,
    };
  } else {
    const newUserDoc = {
      uid: fbUser.uid,
      email: resolvedEmail,
      displayName: resolvedName,
      role: freshInvite.role,
      teamLeaderName: assignedTeamLeader,
      linkedAgentId: '',
      inviteId: freshInvite.inviteId,
      accountStatus: 'active' as UserAccountStatus,
      hasSignedIn: true,
      firstSignInAt: serverTimestamp(),
      lastSignInAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(userRef, newUserDoc);
    accountResult = newUserDoc as unknown as UserAccount;
  }

  const nextUsedCount = freshInvite.usedCount + 1;
  const nextActive =
    freshInvite.maxUses > 0 && nextUsedCount >= freshInvite.maxUses
      ? false
      : true;

  batch.update(doc(db, 'signup_invites', freshInvite.inviteId), {
    usedCount: nextUsedCount,
    lastUsedByUid: fbUser.uid,
    lastUsedAt: serverTimestamp(),
    active: nextActive,
    updatedAt: serverTimestamp(),
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    logId,
    timestamp: serverTimestamp(),
    actorUid: fbUser.uid,
    actorName: resolvedName,
    actorEmail: resolvedEmail,
    actorRole: freshInvite.role,
    agentId: 'system_access',
    ownerUid: fbUser.uid,
    emailAddress: resolvedEmail,
    agentCode: 'ACCESS',
    agentName: resolvedName,
    cerebusTeamLeader: sanitizeStr(
      assignedTeamLeader || 'Operations',
      FIELD_LIMITS.cerebusTeamLeader,
    ),
    actionType: 'invite_claimed' as AuditActionType,
    cycleMonth: '',
    isLateAfterCutoff: false,
    summary: sanitizeStr(
      `${resolvedName} (${resolvedEmail}) registered via signup link with role ${freshInvite.role}${assignedTeamLeader ? ` (${assignedTeamLeader})` : ''}.`,
      FIELD_LIMITS.summary,
    ),
    changes: [
      {
        field: 'Assigned role via signup link',
        previousValue: existingUser ? existingUser.role : '(new account)',
        newValue: `${freshInvite.role}${assignedTeamLeader ? ` · ${assignedTeamLeader}` : ''}`,
      },
    ],
  });

  try {
    await batch.commit();
    return accountResult;
  } catch (error) {
    if (createdNewAuthUser) {
      await fbUser.delete().catch(() => {});
    }
    throw handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${fbUser.uid}`,
    );
  }
}
