import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  KeyRound,
  Loader2,
  User,
  X,
} from 'lucide-react';
import {
  checkDuplicateBankDetails,
  checkDuplicateIdentity,
  createAgentWithDocsAndLog,
  DuplicateBankCheckResult,
  DuplicateIdentityCheckResult,
  fetchAssignedAgentCodesFromRegistry,
  updateAgentPersonalInfoAndDocs,
} from '../services/ledgerService';
import {
  ACCOUNT_TYPES,
  AccountType,
  AgentRecord,
  AgentStatus,
  COUNTRY_OF_BIRTH_NAMES,
  COUNTRY_OF_BIRTH_PRESETS,
  FIELD_LIMITS,
  GENDER_OPTIONS,
  GenderOption,
  GeneratedAgentCredentials,
  getDialCodeForCountry,
  HAT_SIZES,
  HatSize,
  ID_DOCUMENT_TYPES,
  IdDocumentType,
  isAdminOrSuper,
  NEXT_OF_KIN_RELATIONSHIPS,
  normalizeProvinceOption,
  normalizeSalesAreaOption,
  OFFICIAL_TEAM_LEADERS,
  ProcessedProfilePhoto,
  ProcessedUploadFile,
  PROVINCE_OPTIONS,
  SALES_AREA_OPTIONS,
  TSHIRT_SIZES,
  TSHIRT_STYLES,
  TShirtSize,
  TShirtStyle,
  UserAccount,
  YES_NO_OPTIONS,
  YesNo,
} from '../types';
import { OFFICIAL_AGENT_CODES } from '../utils/agentCodeList';
import { getAgentFullName } from '../utils/cycleUtils';
import { processProfilePhotoFile, processUploadFile } from '../utils/fileUtils';
import { BankSelectInput } from './BankSelectInput';
import { FinalConfirmationModal } from './FinalConfirmationModal';
import {
  ExpandedPhotoTarget,
  PhotoLightboxModal,
} from './PhotoLightboxModal';
import {
  ParsedResidentialAddress,
  ResidentialAddressAutocomplete,
} from './ResidentialAddressAutocomplete';
import { SearchableSelect } from './SearchableSelect';

interface AgentFormModalProps {
  mode: 'create' | 'edit';
  initialAgent?: AgentRecord | null;
  activeCycle: string;
  actor?: UserAccount | null;
  selfSignup?: boolean;
  publicSignup?: boolean;
  inviteId?: string;
  initialTeamLeader?: string;
  initialGeographicArea?: string;
  allAgents?: AgentRecord[];
  onClose?: () => void;
  onSuccess: (message: string) => void;
  onSubmitted?: (details: {
    agentId: string;
    agentCode: string;
    fullName: string;
    cycleMonth: string;
    isLateAfterCutoff: boolean;
    credentials?: GeneratedAgentCredentials | null;
  }) => void;
}

function normalizeInitialCountry(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'South Africa';
  if (trimmed.toLowerCase() === 'south african') return 'South Africa';
  const match = COUNTRY_OF_BIRTH_PRESETS.find(
    (c) => c.country.toLowerCase() === trimmed.toLowerCase(),
  );
  return match ? match.country : trimmed;
}

function isPhoneNumberOver100M(raw: string): boolean {
  const cleaned = raw.replace(/\s+/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(cleaned)) return false;
  return Number(cleaned) > 100_000_000;
}

const EMPTY_AGENTS: AgentRecord[] = [];

export function AgentFormModal({
  mode,
  initialAgent,
  activeCycle,
  actor,
  selfSignup = false,
  publicSignup = false,
  inviteId,
  initialTeamLeader = '',
  initialGeographicArea = '',
  allAgents = EMPTY_AGENTS,
  onClose,
  onSuccess,
  onSubmitted,
}: AgentFormModalProps) {
  const isEdit = mode === 'edit' && Boolean(initialAgent);
  const canEditAdminFields = !isEdit || isAdminOrSuper(actor?.role);
  const isInlineSignup = (selfSignup || publicSignup) && !onClose;
  const showUsernameField = !isEdit && !(selfSignup && !publicSignup);

  // 01. Cerebus assignment
  const [username, setUsername] = useState('');
  const [geographicArea, setGeographicArea] = useState(() =>
    normalizeSalesAreaOption(
      initialAgent?.geographicArea || initialGeographicArea || '',
    ),
  );
  const [cerebusTeamLeader, setCerebusTeamLeader] = useState(
    initialAgent?.cerebusTeamLeader ||
      initialTeamLeader ||
      actor?.teamLeaderName ||
      '',
  );
  const [cerebusAgentCode, setCerebusAgentCode] = useState(
    initialAgent?.cerebusAgentCode || '',
  );
  const [momoAgent, setMomoAgent] = useState<YesNo>(
    initialAgent?.momoAgent === 'Yes' ? 'Yes' : 'No',
  );

  const [assignedRegistryCodes, setAssignedRegistryCodes] = useState<string[]>(
    [],
  );

  useEffect(() => {
    let active = true;
    void fetchAssignedAgentCodesFromRegistry().then((codes) => {
      if (active) setAssignedRegistryCodes(codes);
    });
    return () => {
      active = false;
    };
  }, []);

  const assignedAgentCodesSet = React.useMemo(() => {
    const taken = new Set<string>();
    for (const a of allAgents) {
      if (initialAgent && a.agentId === initialAgent.agentId) continue;
      const c = (a.cerebusAgentCode || '').trim().toUpperCase();
      if (c) taken.add(c);
    }
    const currentInitialCode = (initialAgent?.cerebusAgentCode || '')
      .trim()
      .toUpperCase();
    for (const code of assignedRegistryCodes) {
      const normalized = code.trim().toUpperCase();
      if (normalized && (!isEdit || normalized !== currentInitialCode)) {
        taken.add(normalized);
      }
    }
    return taken;
  }, [allAgents, assignedRegistryCodes, initialAgent, isEdit]);

  const allAgentCodeOptions = React.useMemo(() => {
    const codesSet = new Set<string>(OFFICIAL_AGENT_CODES as readonly string[]);
    for (const c of assignedAgentCodesSet) {
      codesSet.add(c);
    }
    if (initialAgent?.cerebusAgentCode) {
      codesSet.add(initialAgent.cerebusAgentCode.trim().toUpperCase());
    }
    if (cerebusAgentCode.trim()) {
      codesSet.add(cerebusAgentCode.trim().toUpperCase());
    }
    return Array.from(codesSet).sort();
  }, [assignedAgentCodesSet, initialAgent, cerebusAgentCode]);

  // 02. Personal identity
  const [firstName, setFirstName] = useState(
    initialAgent?.firstName ||
      (selfSignup && !publicSignup && actor
        ? actor.displayName.split(' ')[0] || ''
        : ''),
  );
  const [middleNames, setMiddleNames] = useState(
    initialAgent?.middleNames || '',
  );
  const [surname, setSurname] = useState(
    initialAgent?.surname ||
      (selfSignup && !publicSignup && actor
        ? actor.displayName.split(' ').slice(1).join(' ')
        : ''),
  );
  const [informalName, setInformalName] = useState(
    initialAgent?.informalName || '',
  );

  const initialNormalizedCountry = normalizeInitialCountry(
    initialAgent?.countryOfBirth || initialAgent?.nationality,
  );
  const initialIsPresetCountry = COUNTRY_OF_BIRTH_NAMES.includes(
    initialNormalizedCountry,
  );
  const [countryOfBirthSelect, setCountryOfBirthSelect] = useState<string>(
    initialIsPresetCountry ? initialNormalizedCountry : 'Other',
  );
  const [otherCountryOfBirth, setOtherCountryOfBirth] = useState<string>(
    initialIsPresetCountry ? '' : initialNormalizedCountry,
  );
  const [countryCode, setCountryCode] = useState<string>(
    initialAgent?.countryCode ||
      getDialCodeForCountry(initialNormalizedCountry) ||
      '',
  );

  const [idDocumentType, setIdDocumentType] = useState<IdDocumentType>(
    initialAgent?.idDocumentType || 'National ID',
  );
  const [passportExpiryDate, setPassportExpiryDate] = useState(
    initialAgent?.passportExpiryDate || '',
  );
  const [idPassportNumber, setIdPassportNumber] = useState(
    initialAgent?.idPassportNumber || '',
  );
  const [dateOfBirth, setDateOfBirth] = useState(
    initialAgent?.dateOfBirth || '',
  );
  const [gender, setGender] = useState<GenderOption>(
    initialAgent?.gender === 'Female' ? 'Female' : 'Male',
  );
  const [isDisabled, setIsDisabled] = useState<YesNo>(
    initialAgent?.isDisabled === 'Yes' ? 'Yes' : 'No',
  );
  const [disabilityType, setDisabilityType] = useState(
    initialAgent?.disabilityType || '',
  );

  const [residentialAddress, setResidentialAddress] = useState(
    initialAgent?.residentialAddress || '',
  );
  const [streetNumber, setStreetNumber] = useState(
    initialAgent?.streetNumber || '',
  );
  const [streetName, setStreetName] = useState(
    initialAgent?.streetName || '',
  );
  const [suburb, setSuburb] = useState(initialAgent?.suburb || '');
  const [townCity, setTownCity] = useState(initialAgent?.townCity || '');
  const [postalCode, setPostalCode] = useState(
    initialAgent?.postalCode || '',
  );
  const [province, setProvince] = useState(() =>
    normalizeProvinceOption(initialAgent?.province || ''),
  );

  // 03. Contact channels
  const [emailAddress, setEmailAddress] = useState(
    initialAgent?.emailAddress ||
      (selfSignup && !publicSignup && actor ? actor.email : ''),
  );
  const [cellphoneNumber, setCellphoneNumber] = useState(
    (initialAgent?.cellphoneNumber || '').replace(/\s+/g, ''),
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    (initialAgent?.whatsappNumber || '').replace(/\s+/g, ''),
  );
  const [nextOfKinName, setNextOfKinName] = useState(
    initialAgent?.nextOfKinName || '',
  );
  const [nextOfKinContactNumber, setNextOfKinContactNumber] = useState(
    (initialAgent?.nextOfKinContactNumber || '').replace(/\s+/g, ''),
  );

  const initialRel = (initialAgent?.nextOfKinRelationship || '').trim();
  const initialIsPresetRel =
    !initialRel ||
    (NEXT_OF_KIN_RELATIONSHIPS as readonly string[]).some(
      (r) => r.toLowerCase() === initialRel.toLowerCase(),
    );
  const [nextOfKinRelSelect, setNextOfKinRelSelect] = useState<string>(() => {
    if (!initialRel) return '';
    const match = NEXT_OF_KIN_RELATIONSHIPS.find(
      (r) => r.toLowerCase() === initialRel.toLowerCase(),
    );
    return match || 'Other';
  });
  const [otherNextOfKinRel, setOtherNextOfKinRel] = useState<string>(
    initialIsPresetRel ? '' : initialRel,
  );
  const [yourComments, setYourComments] = useState(
    initialAgent?.yourComments || '',
  );

  // 04. Kit
  const [tShirtStyle, setTShirtStyle] = useState<TShirtStyle>(
    initialAgent?.tShirtStyle && TSHIRT_STYLES.includes(initialAgent.tShirtStyle)
      ? initialAgent.tShirtStyle
      : 'Male',
  );
  const [tShirtSize, setTShirtSize] = useState<TShirtSize>(
    initialAgent?.tShirtSize || 'M',
  );
  const [hatSize, setHatSize] = useState<HatSize>(
    initialAgent?.hatSize || initialAgent?.tShirtSize || 'M',
  );

  // 05. Payout banking details
  const [bankNameAndCode, setBankNameAndCode] = useState(
    initialAgent?.bankNameAndCode || '',
  );
  const [missingOtherBankFields, setMissingOtherBankFields] = useState(false);
  const [accountHolderName, setAccountHolderName] = useState(
    initialAgent?.accountHolderName || '',
  );
  const [accountType, setAccountType] = useState<AccountType>(
    initialAgent?.accountType || 'Cheque / Current',
  );
  const [accountNumber, setAccountNumber] = useState(
    initialAgent?.accountNumber || '',
  );
  const status: AgentStatus = initialAgent?.status || 'active';

  // 06. Compliance documents & UI states
  const [bankFile, setBankFile] = useState<ProcessedUploadFile | null>(null);
  const [idFile, setIdFile] = useState<ProcessedUploadFile | null>(null);
  const [photoFile, setPhotoFile] = useState<ProcessedProfilePhoto | null>(
    null,
  );
  const [busyUpload, setBusyUpload] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [fileFlag, setFileFlag] = useState('');
  const [error, setError] = useState('');
  const [checkingDuplicateBank, setCheckingDuplicateBank] = useState(false);
  const [duplicateBankResult, setDuplicateBankResult] =
    useState<DuplicateBankCheckResult | null>(null);
  const [checkingDuplicateIdentity, setCheckingDuplicateIdentity] =
    useState(false);
  const [duplicateIdentityResult, setDuplicateIdentityResult] =
    useState<DuplicateIdentityCheckResult | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<{
    agentCode: string;
    fullName: string;
    credentials: GeneratedAgentCredentials;
  } | null>(null);
  const [copiedField, setCopiedField] = useState('');
  const [expandedPhoto, setExpandedPhoto] =
    useState<ExpandedPhotoTarget | null>(null);
  const [showFinalConfirm, setShowFinalConfirm] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const allAgentsRef = useRef(allAgents);
  allAgentsRef.current = allAgents;

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [error]);

  const resolvedCountryOfBirth =
    countryOfBirthSelect === 'Other'
      ? otherCountryOfBirth.trim()
      : countryOfBirthSelect;

  const resolvedNextOfKinRelationship =
    nextOfKinRelSelect === 'Other'
      ? otherNextOfKinRel.trim()
      : nextOfKinRelSelect;

  useEffect(() => {
    const cleanId = idPassportNumber.trim();
    if (cleanId.length < 3 || !firstName.trim() || !surname.trim()) {
      setDuplicateIdentityResult(null);
      setCheckingDuplicateIdentity(false);
      return;
    }

    let active = true;
    setCheckingDuplicateIdentity(true);
    const timer = window.setTimeout(() => {
      void checkDuplicateIdentity(cleanId, firstName, surname, {
        excludeAgentId: initialAgent?.agentId,
        allAgents: allAgentsRef.current,
      })
        .then((res) => {
          if (!active) return;
          setDuplicateIdentityResult(res);
          setCheckingDuplicateIdentity(false);
        })
        .catch(() => {
          if (!active) return;
          setCheckingDuplicateIdentity(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [idPassportNumber, firstName, surname, initialAgent?.agentId]);

  useEffect(() => {
    if (isEdit) return;
    const trimmed = accountNumber.trim();
    if (trimmed.length < 4) {
      setDuplicateBankResult(null);
      setCheckingDuplicateBank(false);
      return;
    }

    let active = true;
    setCheckingDuplicateBank(true);
    const timer = window.setTimeout(() => {
      void checkDuplicateBankDetails(bankNameAndCode, trimmed, {
        actorRole: publicSignup ? undefined : actor?.role,
        teamLeaderName: actor?.teamLeaderName,
        includeCollectionScan: !publicSignup && !selfSignup,
      })
        .then((res) => {
          if (!active) return;
          setDuplicateBankResult(res);
          setCheckingDuplicateBank(false);
        })
        .catch(() => {
          if (!active) return;
          setCheckingDuplicateBank(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    isEdit,
    bankNameAndCode,
    accountNumber,
    publicSignup,
    selfSignup,
    actor?.role,
    actor?.teamLeaderName,
  ]);

  const copyCredential = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(''), 2200);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const handleCountrySelectChange = (selected: string) => {
    setCountryOfBirthSelect(selected);
    if (selected === 'Other') {
      setCountryCode('');
    } else {
      setOtherCountryOfBirth('');
      setCountryCode(getDialCodeForCountry(selected));
    }
  };

  const handleParsedAddress = (parsed: ParsedResidentialAddress) => {
    setResidentialAddress(parsed.residentialAddress);
    if (parsed.streetNumber) setStreetNumber(parsed.streetNumber);
    if (parsed.streetName) setStreetName(parsed.streetName);
    if (parsed.suburb) setSuburb(parsed.suburb);
    if (parsed.townCity) setTownCity(parsed.townCity);
    if (parsed.postalCode) setPostalCode(parsed.postalCode);
    if (parsed.province) setProvince(normalizeProvinceOption(parsed.province));
  };

  const handleUpload = async (
    slot: 'bank' | 'id' | 'photo',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyUpload(slot);
    setFileFlag('');
    setError('');
    try {
      if (slot === 'photo') {
        const processedPhoto = await processProfilePhotoFile(file);
        setPhotoFile(processedPhoto);
      } else {
        const processed = await processUploadFile(file);
        if (slot === 'bank') setBankFile(processed);
        if (slot === 'id') setIdFile(processed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process file.');
    } finally {
      setBusyUpload(null);
    }
  };

  const executeSubmission = async () => {
    setError('');
    setSubmitting(true);
    try {
      if (isEdit && initialAgent && actor) {
        await updateAgentPersonalInfoAndDocs(
          initialAgent,
          {
            emailAddress,
            cerebusAgentCode,
            geographicArea,
            cerebusTeamLeader,
            momoAgent,
            firstName,
            middleNames,
            surname,
            informalName,
            countryOfBirth: resolvedCountryOfBirth,
            countryCode,
            nationality: resolvedCountryOfBirth,
            idDocumentType,
            passportExpiryDate:
              idDocumentType !== 'National ID' ? passportExpiryDate : '',
            idPassportNumber,
            dateOfBirth,
            gender,
            isDisabled,
            disabilityType: isDisabled === 'Yes' ? disabilityType : '',
            residentialAddress,
            streetNumber,
            streetName,
            suburb,
            townCity,
            postalCode,
            province,
            cellphoneNumber,
            whatsappNumber,
            email: emailAddress.trim() || initialAgent.email,
            nextOfKinName,
            nextOfKinContactNumber,
            nextOfKinRelationship: resolvedNextOfKinRelationship,
            tShirtStyle,
            tShirtSize,
            hatSize,
            yourComments,
            status,
            idFile,
            photoFile,
          },
          actor,
        );
        onSuccess(
          `Updated personal details and documentation for ${initialAgent.cerebusAgentCode}.`,
        );
      } else {
        const computedFullName =
          getAgentFullName({ firstName, middleNames, surname }) ||
          emailAddress.trim();
        const effectiveActor: UserAccount =
          !publicSignup && actor
            ? actor
            : {
                uid: 'public_signup',
                email: emailAddress.trim().toLowerCase(),
                displayName: computedFullName,
                role: 'agent',
                teamLeaderName: '',
                linkedAgentId: '',
                createdAt: null,
                updatedAt: null,
              };

        const createdResult = await createAgentWithDocsAndLog(
          {
            username: showUsernameField ? username.trim() : undefined,
            emailAddress,
            cerebusAgentCode,
            geographicArea,
            cerebusTeamLeader,
            momoAgent,
            firstName,
            middleNames,
            surname,
            informalName,
            countryOfBirth: resolvedCountryOfBirth,
            countryCode,
            nationality: resolvedCountryOfBirth,
            idDocumentType,
            passportExpiryDate:
              idDocumentType !== 'National ID' ? passportExpiryDate : '',
            idPassportNumber,
            dateOfBirth,
            gender,
            isDisabled,
            disabilityType: isDisabled === 'Yes' ? disabilityType : '',
            residentialAddress,
            streetNumber,
            streetName,
            suburb,
            townCity,
            postalCode,
            province,
            cellphoneNumber,
            whatsappNumber,
            email: emailAddress,
            nextOfKinName,
            nextOfKinContactNumber,
            nextOfKinRelationship: resolvedNextOfKinRelationship,
            tShirtStyle,
            tShirtSize,
            hatSize,
            yourComments,
            bankNameAndCode,
            accountHolderName,
            accountType,
            accountNumber,
            status,
            cycleMonth: activeCycle,
            bankFile,
            idFile,
            photoFile,
          },
          effectiveActor,
          { selfSignup, publicSignup, inviteId },
        );
        const upperCode = cerebusAgentCode.trim().toUpperCase();
        onSuccess(
          selfSignup || publicSignup
            ? 'Your Cerebus agent profile has been registered and logged.'
            : `Added agent ${upperCode} and generated portal login credentials.`,
        );
        if (createdResult.credentials) {
          setShowFinalConfirm(false);
          setCreatedReceipt({
            agentCode: upperCode,
            fullName: computedFullName,
            credentials: createdResult.credentials,
          });
          if (onSubmitted) {
            onSubmitted({
              agentId: createdResult.agentId,
              agentCode: upperCode,
              fullName: computedFullName,
              cycleMonth: activeCycle,
              isLateAfterCutoff: false,
              credentials: createdResult.credentials,
            });
          }
          return;
        }
      }
      setShowFinalConfirm(false);
      onClose?.();
    } catch (err) {
      setShowFinalConfirm(false);
      let displayError =
        err instanceof Error ? err.message : 'Failed to save agent record.';
      try {
        const parsed = JSON.parse(displayError) as { error?: string };
        if (parsed && typeof parsed.error === 'string' && parsed.error) {
          displayError = parsed.error;
        }
      } catch {
        // Not a JSON-encoded Firestore error payload
      }
      setError(displayError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFileFlag('');
    setAttemptedSubmit(true);

    if (showUsernameField) {
      const cleanUser = username.trim();
      if (!cleanUser) {
        setError('Please create a username to sign in.');
        return;
      }
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(cleanUser)) {
        setError(
          'Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens (no spaces).',
        );
        return;
      }
    }

    if (!geographicArea.trim()) {
      setError('Please select a Sales area.');
      return;
    }

    if (!cerebusTeamLeader.trim()) {
      setError('Please select a Cerebus team leader.');
      return;
    }

    const normalizedCode = cerebusAgentCode.trim().toUpperCase();
    if (!normalizedCode) {
      setError('Please select a Skhokho agent code.');
      return;
    }

    if (!/^[A-Za-z0-9\-_]{2,40}$/.test(normalizedCode)) {
      setError(
        'Skhokho agent code must be 2–40 characters using letters, numbers, hyphens, or underscores.',
      );
      return;
    }

    const initialCodeNormalized = (initialAgent?.cerebusAgentCode || '')
      .trim()
      .toUpperCase();
    if (
      assignedAgentCodesSet.has(normalizedCode) &&
      (!isEdit || normalizedCode !== initialCodeNormalized)
    ) {
      setError(
        `Skhokho agent code ${normalizedCode} is already assigned. Please select an available agent code.`,
      );
      return;
    }

    if (
      !photoFile &&
      (!isEdit || (!initialAgent?.photoDocId && !initialAgent?.photoThumbUrl))
    ) {
      const msg =
        'Agent fact picture is required. Please upload a clear headshot photo.';
      setFileFlag(msg);
      setError(msg);
      return;
    }

    if (!firstName.trim() || !surname.trim()) {
      setError(
        'Please enter both your first name and surname as per your ID document.',
      );
      return;
    }

    if (!resolvedCountryOfBirth) {
      setError('Please select or enter your Country of birth.');
      return;
    }

    if (!countryCode.trim()) {
      setError('Please enter your Country code.');
      return;
    }

    if (idDocumentType !== 'National ID' && !passportExpiryDate.trim()) {
      setError('Please enter your ID document expire date.');
      return;
    }

    if (idPassportNumber.trim().length < 3) {
      setError('ID document number must be at least 3 characters.');
      return;
    }

    if (!dateOfBirth.trim()) {
      setError('Please enter your Date of birth.');
      return;
    }

    if (isDisabled === 'Yes' && !disabilityType.trim()) {
      setError('Please describe the disability type.');
      return;
    }

    if (
      !residentialAddress.trim() ||
      !streetName.trim() ||
      !suburb.trim() ||
      !townCity.trim() ||
      !postalCode.trim() ||
      !province.trim()
    ) {
      setError(
        'Please complete all required residential address fields (address, street name, suburb, town/city, postal code, and province).',
      );
      return;
    }

    if (
      !emailAddress.trim() ||
      emailAddress.trim().length < 3 ||
      !emailAddress.includes('@')
    ) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!isPhoneNumberOver100M(cellphoneNumber)) {
      setError(
        'Please enter a valid Cellphone number greater than 100 000 000 with no spaces (e.g. 0821234567 or 27821234567).',
      );
      return;
    }

    if (whatsappNumber.trim() && !isPhoneNumberOver100M(whatsappNumber)) {
      setError(
        'Please enter a valid WhatsApp number greater than 100 000 000 with no spaces (e.g. 0821234567 or 27821234567).',
      );
      return;
    }

    if (!nextOfKinName.trim()) {
      setError('Please enter your Next of kin name.');
      return;
    }

    if (!isPhoneNumberOver100M(nextOfKinContactNumber)) {
      setError(
        'Please enter a valid Next of Kin contact number greater than 100 000 000 with no spaces.',
      );
      return;
    }

    if (!resolvedNextOfKinRelationship) {
      setError('Please select or specify your Next of Kin relationship.');
      return;
    }

    if (!isEdit) {
      if (missingOtherBankFields) {
        setError('Please enter both the custom bank name and branch code.');
        return;
      }
      if (bankNameAndCode.trim().length < 2) {
        setError('Please select a bank name and branch code.');
        return;
      }
      if (accountHolderName.trim().length < 2) {
        setError('Account holder name must be at least 2 characters.');
        return;
      }
      if (accountNumber.trim().length < 4) {
        setError('Account number must be at least 4 characters.');
        return;
      }
    }

    const enteredFullName = getAgentFullName({
      firstName,
      middleNames,
      surname,
    })
      .trim()
      .toLowerCase();
    const matchingOfficialTl = OFFICIAL_TEAM_LEADERS.find(
      (tl) => tl.toLowerCase() === enteredFullName,
    );
    if (
      matchingOfficialTl &&
      cerebusTeamLeader.trim().toLowerCase() !==
        matchingOfficialTl.toLowerCase()
    ) {
      setError('A team leader cannot belong to another team leader.');
      return;
    }

    if (!isEdit && !bankFile) {
      const msg =
        'Bank statement upload is strictly required. Please attach a bank statement file.';
      setFileFlag(msg);
      setError(msg);
      return;
    }

    if (!idFile && (!isEdit || !initialAgent?.idDocId)) {
      const msg =
        'ID / Passport upload is strictly required. Please attach an ID or passport document.';
      setFileFlag(msg);
      setError(msg);
      return;
    }

    setCheckingDuplicateIdentity(true);
    try {
      const dupId = await checkDuplicateIdentity(
        idPassportNumber,
        firstName,
        surname,
        {
          excludeAgentId: initialAgent?.agentId,
          allAgents: allAgentsRef.current,
        },
      );
      setDuplicateIdentityResult(dupId);
      if (dupId.isDuplicate) {
        setError(
          dupId.reason ||
            'Duplicate signup blocked: an agent with this ID/passport number, first name, and surname is already registered.',
        );
        return;
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify identity details. Please try again.',
      );
      return;
    } finally {
      setCheckingDuplicateIdentity(false);
    }

    if (!isEdit) {
      setCheckingDuplicateBank(true);
      try {
        const dup = await checkDuplicateBankDetails(
          bankNameAndCode,
          accountNumber,
          {
            actorRole: publicSignup ? undefined : actor?.role,
            teamLeaderName: actor?.teamLeaderName,
            includeCollectionScan: !publicSignup && !selfSignup,
          },
        );
        setDuplicateBankResult(dup);
        if (dup.isDuplicate) {
          setError(
            dup.reason ||
              'Duplicate bank details detected: this account number is already registered in the added banks.',
          );
          return;
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to verify banking details. Please try again.',
        );
        return;
      } finally {
        setCheckingDuplicateBank(false);
      }
    }

    const requiresTermsAcceptance = !isEdit && (selfSignup || publicSignup);
    if (requiresTermsAcceptance) {
      setShowFinalConfirm(true);
    } else {
      void executeSubmission();
    }
  };

  const photoPreviewSrc =
    photoFile?.thumbDataUrl || initialAgent?.photoThumbUrl || '';

  const formContent = (
    <form
      onSubmit={handleSubmit}
      className={`p-6 space-y-7 ${
        isInlineSignup ? '' : 'flex-1 overflow-y-auto'
      }`}
    >
      {/* 01 Cerebus assignment */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-2">
          <h3 className="text-sm font-semibold text-slate-900">
            01. Cerebus assignment
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {showUsernameField && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={32}
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.replace(/[\s@]+/g, ''))
                }
                placeholder="Create a username to sign in"
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit &&
                  !/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Sales area <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={geographicArea}
              onChange={(e) => setGeographicArea(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !geographicArea.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            >
              <option value="" disabled>
                Select the area in which you work.
              </option>
              {SALES_AREA_OPTIONS.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
              {geographicArea &&
                !SALES_AREA_OPTIONS.includes(geographicArea) && (
                  <option value={geographicArea}>{geographicArea}</option>
                )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Cerebus team leader <span className="text-red-600">*</span>
            </label>
            <select
              required
              disabled={!canEditAdminFields}
              value={cerebusTeamLeader}
              onChange={(e) => setCerebusTeamLeader(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !cerebusTeamLeader.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            >
              <option value="" disabled>
                Select team leader
              </option>
              {OFFICIAL_TEAM_LEADERS.map((tl) => (
                <option key={tl} value={tl}>
                  {tl}
                </option>
              ))}
              {cerebusTeamLeader &&
                !(OFFICIAL_TEAM_LEADERS as readonly string[]).includes(
                  cerebusTeamLeader,
                ) && (
                  <option value={cerebusTeamLeader}>
                    {cerebusTeamLeader}
                  </option>
                )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Skhokho agent code <span className="text-red-600">*</span>
            </label>
            <SearchableSelect
              value={cerebusAgentCode}
              options={allAgentCodeOptions}
              disabledOptions={assignedAgentCodesSet}
              disabledBadgeText="assigned"
              onChange={(code) => setCerebusAgentCode(code)}
              placeholder="Select Skhokho agent code"
              searchPlaceholder="Search agent code (e.g. CCF047, KZN)..."
              emptyMessage="No agent codes match your search"
              disabled={!canEditAdminFields}
              invalid={attemptedSubmit && !cerebusAgentCode.trim()}
              mono
              uppercase
              ariaLabel="Skhokho agent code"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Would you like to be a MoMo agent? <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={momoAgent}
              onChange={(e) => setMomoAgent(e.target.value as YesNo)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {YES_NO_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* 02 Personal identity */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-2">
          <h3 className="text-sm font-semibold text-slate-900">
            02. Personal identity
          </h3>
        </div>

        {/* Agent Face Picture Upload */}
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border ${
            attemptedSubmit &&
            !photoFile &&
            (!isEdit || (!initialAgent?.photoDocId && !initialAgent?.photoThumbUrl))
              ? 'border-red-400 bg-red-50/50'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div className="flex items-center gap-4 min-w-0">
            {photoPreviewSrc ? (
              <button
                type="button"
                onClick={() =>
                  setExpandedPhoto({
                    title:
                      getAgentFullName({ firstName, middleNames, surname }) ||
                      'Agent fact picture',
                    subtitle:
                      photoFile?.fileName || initialAgent?.photoDocName || '',
                    inlineUrl: photoFile?.dataUrl,
                    docId: photoFile ? undefined : initialAgent?.photoDocId,
                    fallbackThumbUrl: photoPreviewSrc,
                    fileName:
                      photoFile?.fileName || initialAgent?.photoDocName,
                  })
                }
                title="Click to expand whole profile picture"
                className="w-16 h-16 rounded-full overflow-hidden border border-slate-300 bg-white shrink-0 cursor-pointer hover:ring-2 hover:ring-[#0812B8] transition-all"
              >
                <img
                  src={photoPreviewSrc}
                  alt="Agent face preview"
                  className="w-full h-full object-cover"
                />
              </button>
            ) : (
              <div className="w-16 h-16 rounded-full border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                <User className="w-7 h-7" />
              </div>
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-slate-900">
                Agent fact picture <span className="text-red-600">*</span>
              </p>
              <p className="text-xs text-slate-500 truncate">
                {busyUpload === 'photo'
                  ? 'Processing photo...'
                  : photoFile
                    ? photoFile.fileName
                    : initialAgent?.photoDocName
                      ? `Current: ${initialAgent.photoDocName}`
                      : 'Required · Upload a clear headshot photo (PNG, JPG, WebP)'}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0812B8] bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0">
            <Camera className="w-3.5 h-3.5" />
            <span>
              {photoFile || initialAgent?.photoDocName
                ? 'Replace Picture'
                : 'Upload Picture'}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => handleUpload('photo', e)}
              className="sr-only"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              First name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.firstName}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="As per your ID document"
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !firstName.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Middle names
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.middleNames}
              value={middleNames}
              onChange={(e) => setMiddleNames(e.target.value)}
              placeholder="As per your ID document (or leave blank)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Surname <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.surname}
              value={surname}
              onChange={(e) => setSurname(e.target.value)}
              placeholder="As per your ID document"
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !surname.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Informal name
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.informalName}
              value={informalName}
              onChange={(e) => setInformalName(e.target.value)}
              placeholder="What we should call you"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Country of birth <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={countryOfBirthSelect}
              onChange={(e) => handleCountrySelectChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {COUNTRY_OF_BIRTH_PRESETS.map((c) => (
                <option key={c.country} value={c.country}>
                  {c.country}
                </option>
              ))}
              <option value="Other">Other</option>
            </select>
            {countryOfBirthSelect === 'Other' && (
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.countryOfBirth}
                value={otherCountryOfBirth}
                onChange={(e) => setOtherCountryOfBirth(e.target.value)}
                placeholder="Enter country of birth"
                className={`mt-2 w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !otherCountryOfBirth.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Country code <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.countryCode}
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              placeholder="e.g. +27"
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !countryCode.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ID document type <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={idDocumentType}
              onChange={(e) => {
                const nextType = e.target.value as IdDocumentType;
                setIdDocumentType(nextType);
                if (nextType === 'National ID') {
                  setPassportExpiryDate('');
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {ID_DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ID document expire date
              {idDocumentType !== 'National ID' && (
                <span className="text-red-600"> *</span>
              )}
            </label>
            <input
              type="date"
              required={idDocumentType !== 'National ID'}
              disabled={idDocumentType === 'National ID'}
              value={passportExpiryDate}
              onChange={(e) => setPassportExpiryDate(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit &&
                idDocumentType !== 'National ID' &&
                !passportExpiryDate.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ID document number <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={FIELD_LIMITS.idPassportNumber}
              value={idPassportNumber}
              onChange={(e) => setIdPassportNumber(e.target.value)}
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 ${
                duplicateIdentityResult?.isDuplicate ||
                (attemptedSubmit && idPassportNumber.trim().length < 3)
                  ? 'border-red-400 focus:ring-red-500'
                  : 'border-slate-200 focus:ring-blue-600'
              }`}
            />
          </div>

          {duplicateIdentityResult?.isDuplicate && (
            <div
              role="alert"
              className="sm:col-span-2 lg:col-span-3 flex items-start gap-2.5 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Duplicate profile detected:</span>{' '}
                {duplicateIdentityResult.reason}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Date of birth <span className="text-red-600">*</span>
            </label>
            <input
              type="date"
              required
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !dateOfBirth.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Gender <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={gender}
              onChange={(e) => setGender(e.target.value as GenderOption)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {GENDER_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Disabled <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={isDisabled}
              onChange={(e) => {
                const next = e.target.value as YesNo;
                setIsDisabled(next);
                if (next !== 'Yes') {
                  setDisabilityType('');
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {YES_NO_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Disability type
              {isDisabled === 'Yes' && (
                <span className="text-red-600"> *</span>
              )}
            </label>
            <input
              type="text"
              required={isDisabled === 'Yes'}
              disabled={isDisabled !== 'Yes'}
              maxLength={FIELD_LIMITS.disabilityType}
              value={disabilityType}
              onChange={(e) => setDisabilityType(e.target.value)}
              placeholder={
                isDisabled === 'Yes'
                  ? 'Describe disability...'
                  : 'Enabled only when Disabled is set to Yes'
              }
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit &&
                isDisabled === 'Yes' &&
                !disabilityType.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>
        </div>

        {/* Residential Address Search + Separated Fields */}
        <div className="pt-2 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Residential address <span className="text-red-600">*</span>
            </label>
            <ResidentialAddressAutocomplete
              required
              invalid={attemptedSubmit && !residentialAddress.trim()}
              value={residentialAddress}
              onChange={setResidentialAddress}
              onAddressParsed={handleParsedAddress}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Street number
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.streetNumber}
                value={streetNumber}
                onChange={(e) => setStreetNumber(e.target.value)}
                placeholder="e.g. 42 (or leave blank)"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Street name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.streetName}
                value={streetName}
                onChange={(e) => setStreetName(e.target.value)}
                placeholder="e.g. Nelson Mandela Drive"
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !streetName.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Suburb <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.suburb}
                value={suburb}
                onChange={(e) => setSuburb(e.target.value)}
                placeholder="e.g. Sandton"
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !suburb.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Town/city <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.townCity}
                value={townCity}
                onChange={(e) => setTownCity(e.target.value)}
                placeholder="e.g. Johannesburg"
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !townCity.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Postal code <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.postalCode}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="e.g. 2196"
                className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !postalCode.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Province <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !province.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              >
                <option value="" disabled>
                  Select province
                </option>
                {PROVINCE_OPTIONS.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
                {province && !PROVINCE_OPTIONS.includes(province) && (
                  <option value={province}>{province}</option>
                )}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 03 Contact channels */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-2">
          <h3 className="text-sm font-semibold text-slate-900">
            03. Contact channels
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {publicSignup ? 'Email' : 'Email (Login)'}{' '}
              <span className="text-red-600">*</span>
            </label>
            <input
              type="email"
              required
              disabled={!canEditAdminFields || (selfSignup && !publicSignup)}
              maxLength={FIELD_LIMITS.email}
              value={emailAddress}
              onChange={(e) =>
                setEmailAddress(e.target.value.replace(/\s+/g, ''))
              }
              placeholder="agent@cerebus.example"
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !emailAddress.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
            {selfSignup && !publicSignup && (
              <p className="text-[11px] text-slate-500 mt-1">
                Verified via Google sign-in
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Cellphone number <span className="text-red-600">*</span>
            </label>
            <input
              type="tel"
              required
              minLength={9}
              maxLength={FIELD_LIMITS.phone}
              pattern="^\S+$"
              title="Enter cellphone number (> 100 000 000) without spaces"
              value={cellphoneNumber}
              onChange={(e) =>
                setCellphoneNumber(e.target.value.replace(/\s+/g, ''))
              }
              placeholder="27820000000"
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !isPhoneNumberOver100M(cellphoneNumber)
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
            <p className="text-[11px] text-slate-500 mt-1">
              No spaces
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              WhatsApp number
            </label>
            <input
              type="tel"
              maxLength={FIELD_LIMITS.phone}
              pattern="^\S*$"
              title="Enter WhatsApp number (> 100 000 000) without spaces"
              value={whatsappNumber}
              onChange={(e) =>
                setWhatsappNumber(e.target.value.replace(/\s+/g, ''))
              }
              placeholder="27820000000"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              No spaces
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Next of kin name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.nextOfKinName}
              value={nextOfKinName}
              onChange={(e) => setNextOfKinName(e.target.value)}
              placeholder="Full name of who we call to assist you"
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !nextOfKinName.trim()
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Next of Kin contact number <span className="text-red-600">*</span>
            </label>
            <input
              type="tel"
              required
              minLength={9}
              maxLength={FIELD_LIMITS.phone}
              pattern="^\S+$"
              title="Enter contact number (> 100 000 000) without spaces"
              value={nextOfKinContactNumber}
              onChange={(e) =>
                setNextOfKinContactNumber(e.target.value.replace(/\s+/g, ''))
              }
              placeholder="27820000000"
              className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !isPhoneNumberOver100M(nextOfKinContactNumber)
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Next of Kin relationship to you <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={nextOfKinRelSelect}
              onChange={(e) => {
                const next = e.target.value;
                setNextOfKinRelSelect(next);
                if (next !== 'Other') setOtherNextOfKinRel('');
              }}
              className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                attemptedSubmit && !nextOfKinRelSelect
                  ? 'border-red-400'
                  : 'border-slate-200'
              }`}
            >
              <option value="">Select relationship</option>
              {NEXT_OF_KIN_RELATIONSHIPS.map((rel) => (
                <option key={rel} value={rel}>
                  {rel}
                </option>
              ))}
              <option value="Other">Other</option>
            </select>
            {nextOfKinRelSelect === 'Other' && (
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.nextOfKinRelationship}
                value={otherNextOfKinRel}
                onChange={(e) => setOtherNextOfKinRel(e.target.value)}
                placeholder="Specify relationship"
                className={`mt-2 w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  attemptedSubmit && !otherNextOfKinRel.trim()
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              />
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Your comments
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.yourComments}
              value={yourComments}
              onChange={(e) => setYourComments(e.target.value)}
              placeholder="Optional notes or details that we should be made aware of…"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      </section>

      {/* 04 Kit */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-2">
          <h3 className="text-sm font-semibold text-slate-900">04. Kit</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              T-shirt style <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={tShirtStyle}
              onChange={(e) => setTShirtStyle(e.target.value as TShirtStyle)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {TSHIRT_STYLES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              T-shirt size <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={tShirtSize}
              onChange={(e) => setTShirtSize(e.target.value as TShirtSize)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {TSHIRT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Hat size <span className="text-red-600">*</span>
            </label>
            <select
              required
              value={hatSize}
              onChange={(e) => setHatSize(e.target.value as HatSize)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {HAT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* 05 Payout banking details */}
      {!isEdit && (
        <section className="space-y-4">
          <div className="border-b border-slate-200 pb-2">
            <h3 className="text-sm font-semibold text-slate-900">
              05. Payout banking details
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <BankSelectInput
                value={bankNameAndCode}
                onChange={setBankNameAndCode}
                onOtherValidityChange={setMissingOtherBankFields}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account holder name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={FIELD_LIMITS.accountHolderName}
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder="As per your bank statement"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account type <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account number <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={FIELD_LIMITS.accountNumber}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-lg bg-white focus:outline-none focus:ring-2 ${
                  duplicateBankResult?.isDuplicate
                    ? 'border-red-400 focus:ring-red-500'
                    : 'border-slate-200 focus:ring-blue-600'
                }`}
              />
            </div>
          </div>

          {checkingDuplicateBank && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Checking added banks for duplicate account number...</span>
            </div>
          )}

          {!checkingDuplicateBank && duplicateBankResult?.isDuplicate && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Duplicate bank detected:</span>{' '}
                {duplicateBankResult.reason}
              </div>
            </div>
          )}

          {!checkingDuplicateBank &&
            duplicateBankResult &&
            !duplicateBankResult.isDuplicate &&
            duplicateBankResult.bankKey && (
              <div className="flex items-center gap-2 text-xs text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  No duplicate found — this bank account number is unique in the ledger.
                </span>
              </div>
            )}
        </section>
      )}

      {/* 06 Compliance documents */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            06. Compliance documents
          </h3>
          <span className="text-xs font-medium text-red-700">
            All document uploads are required *
          </span>
        </div>
        <div
          className={`grid grid-cols-1 gap-4 ${
            isEdit ? '' : 'sm:grid-cols-2'
          }`}
        >
          {!isEdit && (
            <label
              className={`flex flex-col justify-between gap-2 p-3.5 border border-dashed rounded-lg transition-colors cursor-pointer ${
                attemptedSubmit && !bankFile
                  ? 'border-red-400 bg-red-50/50 hover:bg-red-50'
                  : 'border-slate-300 bg-slate-50 hover:bg-slate-100/70'
              }`}
            >
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-900 block">
                  Upload bank statement <span className="text-red-600">*</span>
                </span>
                <span className="text-xs text-slate-500 block truncate">
                  {busyUpload === 'bank'
                    ? 'Processing...'
                    : bankFile
                      ? bankFile.fileName
                      : 'Required · PDF, PNG, JPG'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                <FileUp className="w-3.5 h-3.5" />
                {bankFile ? 'Replace File' : 'Select File'}
              </span>
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => handleUpload('bank', e)}
                className="sr-only"
              />
            </label>
          )}

          <label
            className={`flex flex-col justify-between gap-2 p-3.5 border border-dashed rounded-lg transition-colors cursor-pointer ${
              attemptedSubmit && !idFile && (!isEdit || !initialAgent?.idDocId)
                ? 'border-red-400 bg-red-50/50 hover:bg-red-50'
                : 'border-slate-300 bg-slate-50 hover:bg-slate-100/70'
            }`}
          >
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-900 block">
                Upload ID/passport <span className="text-red-600">*</span>
              </span>
              <span className="text-xs text-slate-500 block truncate">
                {busyUpload === 'id'
                  ? 'Processing...'
                  : idFile
                    ? idFile.fileName
                    : initialAgent?.idDocName
                      ? `Current: ${initialAgent.idDocName}`
                      : 'Required · PDF, PNG, JPG'}
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
              <FileUp className="w-3.5 h-3.5" />
              {idFile || initialAgent?.idDocName ? 'Replace ID' : 'Select File'}
            </span>
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => handleUpload('id', e)}
              className="sr-only"
            />
          </label>
        </div>

        {fileFlag && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Flagged:</span> {fileFlag}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div
          ref={errorRef}
          role="alert"
          className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700"
        >
          {error}
        </div>
      )}

      <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={
            submitting ||
            busyUpload !== null ||
            checkingDuplicateIdentity ||
            Boolean(duplicateIdentityResult?.isDuplicate) ||
            (!isEdit &&
              (checkingDuplicateBank || Boolean(duplicateBankResult?.isDuplicate)))
          }
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>
            {isEdit
              ? 'Save Personal Info & Docs'
              : selfSignup || publicSignup
                ? 'Submit Agent Registration'
                : 'Create Agent Record'}
          </span>
        </button>
      </div>
    </form>
  );

  const requiresTermsAcceptance = !isEdit && (selfSignup || publicSignup);

  const finalConfirmDialog = requiresTermsAcceptance ? (
    <FinalConfirmationModal
      open={showFinalConfirm}
      title="Final Confirmation, Terms & Conditions"
      subtitle="Please review your selected agent code, personal identity, team lead, and banking details before accepting the Terms & Conditions."
      agentCode={cerebusAgentCode.trim().toUpperCase()}
      agentName={
        getAgentFullName({ firstName, middleNames, surname }) ||
        emailAddress.trim()
      }
      idDocumentType={idDocumentType}
      idPassportNumber={idPassportNumber}
      countryOfBirth={resolvedCountryOfBirth}
      teamLeader={cerebusTeamLeader}
      geographicArea={geographicArea}
      banking={{
        bankNameAndCode,
        accountHolderName,
        accountType,
        accountNumber,
      }}
      submitting={submitting}
      submitLabel="Accept Terms & Submit Registration"
      onCancel={() => {
        if (!submitting) setShowFinalConfirm(false);
      }}
      onConfirm={() => {
        void executeSubmission();
      }}
    />
  ) : null;

  if (isInlineSignup) {
    return (
      <>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-lg font-semibold text-slate-900">
              Cerebus Agent Onboarding Form
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete your Cerebus assignment, personal identity, contact channels, uniform kit, payout banking account, and compliance documents.
            </p>
          </div>
          {formContent}
        </div>
        {finalConfirmDialog}
        <PhotoLightboxModal
          target={expandedPhoto}
          onClose={() => setExpandedPhoto(null)}
        />
      </>
    );
  }

  if (createdReceipt) {
    const portalUrl = window.location.origin;
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Agent Created · Login Credentials Generated
                </h2>
                <p className="text-xs text-slate-500">
                  {createdReceipt.fullName} ({createdReceipt.agentCode})
                </p>
              </div>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={() => {
                  if (publicSignup || selfSignup) {
                    window.location.href = window.location.origin;
                  } else {
                    onClose();
                  }
                }}
                aria-label="Close modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="p-6 space-y-4">
            <div className="bg-[#0B1120] text-white rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <KeyRound className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Save your <span className="text-white font-medium">User Login</span> and{' '}
                    <span className="text-white font-medium">Temporary Password</span> now to log into your agent portal later.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copyCredential(
                      'all',
                      `Portal URL: ${portalUrl}\nUser Login: ${createdReceipt.credentials.loginUsername}\nTemp Password: ${createdReceipt.credentials.tempPassword}`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#1420D8] rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedField === 'all' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy All</span>
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-400 block">User Login</span>
                    <span className="font-mono font-semibold text-sm text-white">
                      {createdReceipt.credentials.loginUsername}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void copyCredential(
                        'login',
                        createdReceipt.credentials.loginUsername,
                      )
                    }
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                  >
                    {copiedField === 'login' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-400 block">
                      Temporary Password
                    </span>
                    <span className="font-mono font-semibold text-sm text-amber-300">
                      {createdReceipt.credentials.tempPassword}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void copyCredential(
                        'password',
                        createdReceipt.credentials.tempPassword,
                      )
                    }
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                  >
                    {copiedField === 'password' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (publicSignup || selfSignup) {
                    window.location.href = window.location.origin;
                  } else {
                    onClose?.();
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {isEdit
                  ? `Edit Personal Info & Docs · ${initialAgent?.cerebusAgentCode}`
                  : 'Signup / Add Cerebus Agent'}
              </h2>
              {isEdit && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Changes to personal fields or uploaded documents are logged to the immutable audit trail.
                </p>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {formContent}
        </div>
      </div>
      {finalConfirmDialog}
      <PhotoLightboxModal
        target={expandedPhoto}
        onClose={() => setExpandedPhoto(null)}
      />
    </>
  );
}
