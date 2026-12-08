export type UserRole = 'super_user' | 'admin' | 'team_leader' | 'agent';

export function isSuperUser(role?: UserRole | null): boolean {
  return role === 'super_user';
}

export function isAdminOrSuper(role?: UserRole | null): boolean {
  return role === 'super_user' || role === 'admin';
}

export type UserAccountStatus = 'active' | 'disabled' | 'archived';

export type IdDocumentType =
  | 'National ID'
  | 'Passport'
  | "Driver's License"
  | 'Asylum / Permit';

export type TShirtStyle = 'Male' | 'Female';

export type TShirtSize = 'XS' | 'S' | 'M' | 'L' | 'XL' | '2XL' | '3XL';
export type HatSize = 'XS' | 'S' | 'M' | 'L' | 'XL' | '2XL' | '3XL';
export type YesNo = 'Yes' | 'No';
export type GenderOption = 'Male' | 'Female';

export type AccountType =
  | 'Cheque / Current'
  | 'Savings'
  | 'Transmission'
  | 'Business';

export type AgentStatus = 'active' | 'inactive' | 'pending_review';

export type VerificationStatus =
  | 'pending'
  | 'confirmed'
  | 'late_flagged'
  | 'admin_verified'
  | 'verified'
  | 'rejected';

export type ActionKind = 'confirmed_existing' | 'updated_banking';

export type DocCategory =
  | 'bank_statement'
  | 'id_passport'
  | 'contract'
  | 'profile_photo';

export type AuditActionType =
  | 'agent_created'
  | 'personal_info_updated'
  | 'banking_updated'
  | 'monthly_confirmed'
  | 'document_uploaded'
  | 'documents_admin_verified'
  | 'documents_super_confirmed'
  | 'documents_verification_reset'
  | 'payment_admin_verified'
  | 'payment_verified'
  | 'payment_rejected'
  | 'role_updated'
  | 'user_status_updated'
  | 'invite_claimed'
  | 'change_request_created'
  | 'change_request_resolved';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  teamLeaderName?: string;
  linkedAgentId?: string;
  inviteId?: string;
  createdAt: unknown;
  updatedAt: unknown;
  hasSignedIn?: boolean;
  firstSignInAt?: unknown;
  lastSignInAt?: unknown;
  accountStatus?: UserAccountStatus;
}

export interface SignupInvite {
  inviteId: string;
  role: UserRole;
  teamLeaderName: string;
  geographicArea: string;
  label: string;
  active: boolean;
  maxUses: number;
  usedCount: number;
  createdByUid: string;
  createdByName: string;
  createdByRole: UserRole;
  createdAt: unknown;
  updatedAt: unknown;
  lastUsedAt?: unknown;
  lastUsedByUid?: string;
}

export interface AgentLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  capturedAt?: string;
}

export interface AgentRecord {
  agentId: string;
  ownerUid: string;
  createdByUid: string;
  timestamp: unknown;
  updatedAt: unknown;
  emailAddress: string;
  cerebusAgentCode: string;
  geographicArea: string;
  cerebusTeamLeader: string;
  momoAgent?: YesNo;
  firstName: string;
  middleNames: string;
  surname: string;
  informalName?: string;
  nationality: string;
  countryOfBirth?: string;
  countryCode?: string;
  idDocumentType: IdDocumentType;
  passportExpiryDate?: string;
  idPassportNumber: string;
  dateOfBirth?: string;
  gender?: GenderOption;
  isDisabled?: YesNo;
  disabilityType?: string;
  residentialAddress?: string;
  streetNumber?: string;
  streetName?: string;
  suburb?: string;
  townCity?: string;
  postalCode?: string;
  province?: string;
  cellphoneNumber: string;
  whatsappNumber: string;
  email: string;
  nextOfKinName?: string;
  nextOfKinContactNumber?: string;
  nextOfKinRelationship?: string;
  tShirtStyle: TShirtStyle;
  tShirtSize: TShirtSize;
  hatSize?: HatSize;
  yourComments: string;
  bankNameAndCode: string;
  accountHolderName: string;
  accountType: AccountType;
  accountNumber: string;
  latestBankCycle?: string;
  latestBankDocId?: string;
  latestBankDocName?: string;
  idDocId?: string;
  idDocName?: string;
  contractDocId?: string;
  contractDocName?: string;
  photoDocId?: string;
  photoDocName?: string;
  photoThumbUrl?: string;
  location?: AgentLocation;
  locationLat?: number;
  locationLng?: number;
  locationAccuracy?: number;
  locationCapturedAt?: string;
  status: AgentStatus;
  docsAdminConfirmed?: boolean;
  docsAdminConfirmedByUid?: string;
  docsAdminConfirmedByName?: string;
  docsAdminConfirmedAt?: string;
  docsSuperConfirmed?: boolean;
  docsSuperConfirmedByUid?: string;
  docsSuperConfirmedByName?: string;
  docsSuperConfirmedAt?: string;
  docsVerificationNotes?: string;
}

export interface MonthlyConfirmation {
  confirmationId: string;
  agentId: string;
  ownerUid: string;
  agentCode: string;
  agentName: string;
  emailAddress: string;
  cerebusTeamLeader: string;
  geographicArea: string;
  cycleMonth: string;
  cutoffDate: string;
  isLateAfterCutoff: boolean;
  actionKind: ActionKind;
  bankNameAndCode: string;
  accountHolderName: string;
  accountType: AccountType;
  accountNumber: string;
  previousBankSummary?: string;
  bankDocId?: string;
  bankDocName?: string;
  verificationStatus: VerificationStatus;
  submittedByUid: string;
  submittedByName: string;
  submittedAt: unknown;
  updatedAt: unknown;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  reviewerNotes?: string;
  adminConfirmed?: boolean;
  adminConfirmedByUid?: string;
  adminConfirmedByName?: string;
  adminConfirmedAt?: string;
  superConfirmed?: boolean;
  superConfirmedByUid?: string;
  superConfirmedByName?: string;
  superConfirmedAt?: string;
  location?: AgentLocation;
  locationLat?: number;
  locationLng?: number;
  locationAccuracy?: number;
  locationCapturedAt?: string;
}

export interface AgentDocument {
  docId: string;
  agentId: string;
  ownerUid: string;
  emailAddress: string;
  cerebusTeamLeader: string;
  docCategory: DocCategory;
  cycleMonth: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  uploadedByUid: string;
  uploadedByName: string;
  uploadedAt: unknown;
}

export interface AuditChangeItem {
  field: string;
  previousValue: string;
  newValue: string;
}

export interface AuditLogEntry {
  logId: string;
  timestamp: unknown;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  agentId: string;
  ownerUid: string;
  emailAddress: string;
  agentCode: string;
  agentName: string;
  cerebusTeamLeader: string;
  actionType: AuditActionType;
  cycleMonth: string;
  isLateAfterCutoff: boolean;
  summary: string;
  changes: AuditChangeItem[];
}

export interface ProcessedUploadFile {
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
}

export interface ProcessedProfilePhoto extends ProcessedUploadFile {
  thumbDataUrl: string;
}

export const FIELD_LIMITS = {
  email: 200,
  cerebusAgentCode: 40,
  geographicArea: 120,
  cerebusTeamLeader: 120,
  firstName: 80,
  middleNames: 120,
  surname: 80,
  informalName: 80,
  nationality: 80,
  countryOfBirth: 80,
  countryCode: 16,
  passportExpiryDate: 20,
  idPassportNumber: 60,
  dateOfBirth: 20,
  disabilityType: 200,
  residentialAddress: 300,
  streetNumber: 40,
  streetName: 160,
  suburb: 120,
  townCity: 120,
  postalCode: 20,
  province: 80,
  phone: 40,
  nextOfKinName: 120,
  nextOfKinRelationship: 80,
  yourComments: 1000,
  bankNameAndCode: 120,
  accountHolderName: 120,
  accountNumber: 40,
  reviewerNotes: 500,
  summary: 500,
} as const;

export const ID_DOCUMENT_TYPES: IdDocumentType[] = [
  'National ID',
  'Passport',
  "Driver's License",
  'Asylum / Permit',
];

export const TSHIRT_STYLES: TShirtStyle[] = ['Male', 'Female'];

export const TSHIRT_SIZES: TShirtSize[] = [
  'XS',
  'S',
  'M',
  'L',
  'XL',
  '2XL',
  '3XL',
];

export const HAT_SIZES: HatSize[] = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];

export const YES_NO_OPTIONS: YesNo[] = ['Yes', 'No'];

export const GENDER_OPTIONS: GenderOption[] = ['Male', 'Female'];

export const COUNTRY_OF_BIRTH_PRESETS = [
  { country: 'South Africa', dialCode: '+27' },
  { country: 'Malawi', dialCode: '+265' },
  { country: 'Mozambique', dialCode: '+258' },
  { country: 'Zimbabwe', dialCode: '+263' },
] as const;

export const COUNTRY_OF_BIRTH_NAMES: string[] = COUNTRY_OF_BIRTH_PRESETS.map(
  (c) => c.country,
);

export function getDialCodeForCountry(country: string): string {
  const match = COUNTRY_OF_BIRTH_PRESETS.find(
    (c) => c.country.toLowerCase() === country.trim().toLowerCase(),
  );
  return match ? match.dialCode : '';
}

export const BANK_NAME_AND_CODE_OPTIONS = [
  'ABSA (632005)',
  'Bank Zero (888000)',
  'Capitec (470010)',
  'FNB (250655)',
  'HelloPaisa – Bidvest Bank Alliance (683000)',
  'IMB – Bank Zero (888000)',
  'Mama Money – Bank Zero (888000)',
  'Mukuru – Access Bank (410506)',
  'Mukuru – Bank Zero (435000)',
  'Nedbank (198765)',
  'Standard Bank (051001)',
] as const;

export const NEXT_OF_KIN_RELATIONSHIPS = [
  'Partner',
  'Spouse',
  'Mother',
  'Father',
  'Son',
  'Daughter',
  'Sibling',
] as const;

export const ACCOUNT_TYPES: AccountType[] = [
  'Cheque / Current',
  'Savings',
  'Transmission',
  'Business',
];

export const SOUTH_AFRICAN_PROVINCES = [
  { code: 'EC', name: 'Eastern Cape' },
  { code: 'FS', name: 'Free State' },
  { code: 'GP', name: 'Gauteng' },
  { code: 'KZ', name: 'KwaZulu-Natal' },
  { code: 'LP', name: 'Limpopo' },
  { code: 'MP', name: 'Mpumalanga' },
  { code: 'NC', name: 'Northern Cape' },
  { code: 'NW', name: 'North West' },
  { code: 'WC', name: 'Western Cape' },
] as const;

export const PROVINCE_OPTIONS: string[] = SOUTH_AFRICAN_PROVINCES.map(
  (p) => p.name,
);

export const SALES_AREA_OPTIONS: string[] = SOUTH_AFRICAN_PROVINCES.map(
  (p) => `${p.code} - ${p.name}`,
);

export const GEOGRAPHIC_AREAS = SALES_AREA_OPTIONS;
export type GeographicArea = string;

export function normalizeProvinceOption(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();
  if (upper === 'GAU' || upper === 'GP' || lower.includes('gauteng')) {
    return 'Gauteng';
  }
  if (
    upper === 'KZN' ||
    upper === 'KZ' ||
    lower.includes('kwazulu') ||
    lower.includes('natal')
  ) {
    return 'KwaZulu-Natal';
  }
  for (const prov of SOUTH_AFRICAN_PROVINCES) {
    if (
      upper === prov.code ||
      lower === prov.name.toLowerCase() ||
      lower === `${prov.code} - ${prov.name}`.toLowerCase()
    ) {
      return prov.name;
    }
  }
  return trimmed;
}

export function normalizeSalesAreaOption(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();
  if (
    upper === 'KZN' ||
    upper === 'KZ' ||
    lower.includes('kwazulu') ||
    lower.includes('durban')
  ) {
    return 'KZ - KwaZulu-Natal';
  }
  if (
    upper === 'GAU' ||
    upper === 'GP' ||
    lower.includes('gauteng') ||
    lower.includes('johannesburg') ||
    lower.includes('pretoria') ||
    lower.includes('sandton')
  ) {
    return 'GP - Gauteng';
  }
  for (const prov of SOUTH_AFRICAN_PROVINCES) {
    const formatted = `${prov.code} - ${prov.name}`;
    if (
      upper === prov.code ||
      lower === prov.name.toLowerCase() ||
      lower === formatted.toLowerCase()
    ) {
      return formatted;
    }
  }
  return trimmed;
}

export const OFFICIAL_TEAM_LEADERS = [
  'Innocent Chauke',
  'John Busimbe',
  'Munyaradzi Dendere',
  'Cerebus TL',
] as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'sikhosana.ts@gmail.com';
export const BOOTSTRAPPED_SUPER_USER_NAME = 'Thulani Sikhosana';
export const ADMIN_LOGIN_EMAIL = 'admin@cerebus.co.za';
export const AGENT_LOGIN_DOMAIN = 'agent.cerebus.co.za';
export const ADMIN_ACTIVATION_EMAILS = [
  BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase(),
  ADMIN_LOGIN_EMAIL.toLowerCase(),
];

export function isPrimarySuperUserAccount(
  user: Pick<UserAccount, 'email' | 'displayName'>,
): boolean {
  const email = (user.email || '').trim().toLowerCase();
  const name = (user.displayName || '').trim().toLowerCase();
  return (
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ||
    email === ADMIN_LOGIN_EMAIL.toLowerCase() ||
    name === BOOTSTRAPPED_SUPER_USER_NAME.toLowerCase()
  );
}

export interface GeneratedAgentCredentials {
  loginUsername: string;
  authEmail: string;
  tempPassword: string;
}

export interface CreateAgentResult {
  agentId: string;
  credentials: GeneratedAgentCredentials | null;
}

export type SignupSource = 'public_signup' | 'self_signup' | 'staff_onboarded';

export interface SignupDetailsRecord {
  agentId: string;
  ownerUid: string;
  cerebusAgentCode: string;
  cerebusTeamLeader: string;
  geographicArea: string;
  fullName: string;
  emailAddress: string;
  cellphoneNumber: string;
  loginUsername: string;
  authEmail: string;
  initialTempPassword?: string;
  signupSource: SignupSource;
  inviteId?: string;
  submittedByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type ChangeRequestCategory =
  | 'personal_info'
  | 'user_role'
  | 'user_removal'
  | 'agent_removal'
  | 'other';

export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ChangeRequestRecord {
  requestId: string;
  category: ChangeRequestCategory;
  status: ChangeRequestStatus;
  targetType: 'agent' | 'user';
  targetId: string;
  targetCode: string;
  targetName: string;
  targetEmail: string;
  cerebusTeamLeader: string;
  fieldSummary: string;
  requestedChanges: string;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  requestedByEmail: string;
  requestedByRole: UserRole;
  resolvedByUid: string;
  resolvedByName: string;
  resolvedAt: string;
  resolutionNotes: string;
  createdAt: unknown;
  updatedAt: unknown;
}


