import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';

export interface CerebusAgentRecord {
  id: string;
  agentCode: string;
  fullName: string;
  email: string;
  dealerCode: string;
  complianceStatus: string;
  paymentStatus: string;
  ledgerBalance: string;
  updatedAt: string;
}

export interface CerebusVerifyResponse {
  configured: boolean;
  verified: boolean;
  permissionDenied?: boolean;
  reason?: string;
  agent?: CerebusAgentRecord;
}

export interface CerebusRosterResponse {
  configured: boolean;
  configSource?: 'env' | 'saved' | 'none';
  permissionDenied?: boolean;
  projectId?: string;
  databaseId?: string;
  collection?: string;
  error?: string;
  agents: CerebusAgentRecord[];
}

const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const DATABASE_ID_RE = /^(\(default\)|[a-z][a-z0-9-]{2,62})$/;
const COLLECTION_RE = /^[A-Za-z0-9_-]{1,64}$/;

interface SavedCerebusConfig {
  projectId: string;
  databaseId: string;
  collection: string;
  updatedAt?: string;
}

let savedCerebusConfig: SavedCerebusConfig | null = null;

function getOrInitApp(name: string, projectId: string): App {
  const existing = getApps().find((a) => a.name === name);
  if (existing) return existing;
  return initializeApp({ projectId }, name);
}

async function readSavedCerebusConfig(): Promise<SavedCerebusConfig | null> {
  return savedCerebusConfig;
}

export async function saveAdminCerebusConfig(input: {
  projectId: unknown;
  databaseId?: unknown;
  collection?: unknown;
}): Promise<{ ok: boolean; error?: string; config?: SavedCerebusConfig }> {
  const projectId = typeof input.projectId === 'string' ? input.projectId.trim() : '';
  const rawDb = typeof input.databaseId === 'string' ? input.databaseId.trim() : '';
  const databaseId = rawDb || '(default)';
  const rawCol = typeof input.collection === 'string' ? input.collection.trim() : '';
  const collection = rawCol || 'agents';

  if (!PROJECT_ID_RE.test(projectId)) {
    return {
      ok: false,
      error:
        'Project ID must be 6–30 lowercase letters, digits, or hyphens (e.g. cerebus-ledger-prod).',
    };
  }
  if (!DATABASE_ID_RE.test(databaseId)) {
    return {
      ok: false,
      error: 'Database ID must be "(default)" or a valid Firestore database name.',
    };
  }
  if (!COLLECTION_RE.test(collection)) {
    return {
      ok: false,
      error: 'Collection name may only contain letters, digits, hyphens, and underscores.',
    };
  }

  const record: SavedCerebusConfig = {
    projectId,
    databaseId,
    collection,
    updatedAt: new Date().toISOString(),
  };
  savedCerebusConfig = record;
  return { ok: true, config: record };
}

export async function clearAdminCerebusConfig(): Promise<boolean> {
  savedCerebusConfig = null;
  return true;
}

async function getCerebusConfig(): Promise<{
  projectId: string;
  databaseId: string;
  collection: string;
  source: 'env' | 'saved' | 'none';
}> {
  const envProjectId = (process.env.CEREBUS_FIREBASE_PROJECT_ID ?? '').trim();
  const envDatabaseId =
    (process.env.CEREBUS_FIREBASE_DATABASE_ID ?? '(default)').trim() || '(default)';
  const envCollection = (process.env.CEREBUS_AGENTS_COLLECTION ?? 'agents').trim() || 'agents';

  if (envProjectId) {
    return {
      projectId: envProjectId,
      databaseId: envDatabaseId,
      collection: envCollection,
      source: 'env',
    };
  }

  const saved = await readSavedCerebusConfig();
  if (saved) {
    return {
      projectId: saved.projectId,
      databaseId: saved.databaseId,
      collection: saved.collection,
      source: 'saved',
    };
  }

  return {
    projectId: '',
    databaseId: envDatabaseId,
    collection: envCollection,
    source: 'none',
  };
}

async function getCerebusDb(): Promise<{
  db: Firestore;
  projectId: string;
  databaseId: string;
  collection: string;
  source: 'env' | 'saved';
} | null> {
  const cfg = await getCerebusConfig();
  if (!cfg.projectId || cfg.source === 'none') return null;

  const app = getOrInitApp(`cerebus-${cfg.projectId}`, cfg.projectId);
  const db =
    cfg.databaseId && cfg.databaseId !== '(default)'
      ? getFirestore(app, cfg.databaseId)
      : getFirestore(app);
  return {
    db,
    projectId: cfg.projectId,
    databaseId: cfg.databaseId,
    collection: cfg.collection,
    source: cfg.source,
  };
}

function formatDocTimestamp(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (typeof val === 'string') return val;
  return '';
}

function normalizeAgentDoc(id: string, data: Record<string, unknown>): CerebusAgentRecord {
  const agentCode = String(
    data.agentCode ?? data.code ?? data.oracleNumber ?? data.agentNumber ?? id
  );
  const firstLast = [data.firstName, data.surname ?? data.lastName]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .join(' ');
  const fullName = String(data.fullName ?? data.name ?? (firstLast || `Agent ${agentCode}`));
  const email = String(data.email ?? data.emailAddress ?? '');
  const dealerCode = String(data.dealerCode ?? '1251511');
  const rawActive = data.active ?? data.isActive;
  const rawCompliance =
    data.complianceStatus ?? data.status ?? (rawActive === false ? 'inactive' : 'compliant');
  const complianceStatus = String(rawCompliance).toLowerCase();
  const paymentStatus = String(data.paymentStatus ?? data.payoutStatus ?? 'current');
  const rawBalance = data.ledgerBalance ?? data.balance ?? data.commissionBalance ?? '';
  const ledgerBalance =
    typeof rawBalance === 'number'
      ? `R ${rawBalance.toFixed(2)}`
      : String(rawBalance || '—');
  const updatedAt = formatDocTimestamp(data.updatedAt ?? data.lastSyncedAt ?? data.createdAt);

  return {
    id,
    agentCode,
    fullName,
    email,
    dealerCode,
    complianceStatus,
    paymentStatus,
    ledgerBalance,
    updatedAt,
  };
}

function isPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions');
}

export async function verifyAgentInCerebus(agentCode: string): Promise<CerebusVerifyResponse> {
  const ctx = await getCerebusDb();
  if (!ctx) {
    return {
      configured: false,
      verified: true,
    };
  }

  try {
    const col = ctx.db.collection(ctx.collection);
    let matchedDoc: { id: string; data: Record<string, unknown> } | null = null;

    const directSnap = await col.doc(agentCode).get();
    if (directSnap.exists) {
      matchedDoc = {
        id: directSnap.id,
        data: (directSnap.data() ?? {}) as Record<string, unknown>,
      };
    }

    if (!matchedDoc) {
      const candidateFields = ['agentCode', 'code', 'oracleNumber', 'agentNumber'];
      for (const field of candidateFields) {
        const snap = await col.where(field, '==', agentCode).limit(1).get();
        if (!snap.empty) {
          const doc = snap.docs[0];
          matchedDoc = { id: doc.id, data: doc.data() as Record<string, unknown> };
          break;
        }
      }
    }

    if (!matchedDoc) {
      return {
        configured: true,
        verified: false,
        reason: `Agent code "${agentCode}" was not found in the Cerebus ledger.`,
      };
    }

    const agent = normalizeAgentDoc(matchedDoc.id, matchedDoc.data);
    const blockedStates = ['suspended', 'blocked', 'inactive', 'non-compliant', 'revoked'];
    if (blockedStates.includes(agent.complianceStatus)) {
      return {
        configured: true,
        verified: false,
        agent,
        reason: `Agent compliance status is "${agent.complianceStatus}" in Cerebus.`,
      };
    }

    return {
      configured: true,
      verified: true,
      agent,
    };
  } catch (err) {
    if (isPermissionError(err)) {
      return {
        configured: true,
        verified: false,
        permissionDenied: true,
        reason:
          'Permission denied reading Cerebus Firestore. Grant roles/datastore.viewer to the preview service account on a user-owned Firebase project.',
      };
    }
    return {
      configured: true,
      verified: false,
      reason: 'Could not reach Cerebus Firestore right now.',
    };
  }
}

export async function fetchCerebusRoster(limitCount = 100): Promise<CerebusRosterResponse> {
  const ctx = await getCerebusDb();
  if (!ctx) {
    const cfg = await getCerebusConfig();
    return {
      configured: false,
      configSource: 'none',
      databaseId: cfg.databaseId,
      collection: cfg.collection,
      agents: [],
    };
  }

  try {
    const capped = Math.min(Math.max(1, limitCount), 100);
    const snap = await ctx.db.collection(ctx.collection).limit(capped).get();
    const agents = snap.docs.map((doc) =>
      normalizeAgentDoc(doc.id, doc.data() as Record<string, unknown>)
    );
    agents.sort((a, b) => a.agentCode.localeCompare(b.agentCode));

    return {
      configured: true,
      configSource: ctx.source,
      projectId: ctx.projectId,
      databaseId: ctx.databaseId,
      collection: ctx.collection,
      agents,
    };
  } catch (err) {
    if (isPermissionError(err)) {
      return {
        configured: true,
        configSource: ctx.source,
        permissionDenied: true,
        projectId: ctx.projectId,
        databaseId: ctx.databaseId,
        collection: ctx.collection,
        error:
          'Permission denied reading Cerebus Firestore. Grant roles/datastore.viewer to the preview service account.',
        agents: [],
      };
    }
    return {
      configured: true,
      configSource: ctx.source,
      projectId: ctx.projectId,
      databaseId: ctx.databaseId,
      collection: ctx.collection,
      error: 'Unable to query Cerebus Firestore.',
      agents: [],
    };
  }
}
