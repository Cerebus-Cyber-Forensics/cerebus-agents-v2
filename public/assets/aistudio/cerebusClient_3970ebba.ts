import type { CerebusAgentRecord } from '../types/onboarding';

export interface VerifyCerebusResult {
  ok: boolean;
  configured: boolean;
  verified: boolean;
  permissionDenied?: boolean;
  reason?: string;
  agent?: CerebusAgentRecord;
}

export interface FetchCerebusRosterResult {
  ok: boolean;
  configured: boolean;
  configSource?: 'env' | 'saved' | 'none';
  permissionDenied?: boolean;
  projectId?: string;
  databaseId?: string;
  collection?: string;
  error?: string;
  agents: CerebusAgentRecord[];
}

export async function verifyAgentWithCerebus(agentCode: string): Promise<VerifyCerebusResult> {
  try {
    const res = await fetch('/api/cerebus/verify-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentCode }),
    });
    const json = (await res.json()) as Partial<VerifyCerebusResult>;
    return {
      ok: res.ok && Boolean(json.ok),
      configured: Boolean(json.configured),
      verified: Boolean(json.verified),
      permissionDenied: Boolean(json.permissionDenied),
      reason: json.reason,
      agent: json.agent,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      verified: true,
      reason: 'Cerebus verification service unreachable.',
    };
  }
}

export async function fetchCerebusAgentRoster(): Promise<FetchCerebusRosterResult> {
  try {
    const res = await fetch('/api/cerebus/agents');
    const json = (await res.json()) as Partial<FetchCerebusRosterResult>;
    return {
      ok: res.ok && Boolean(json.ok),
      configured: Boolean(json.configured),
      configSource: json.configSource,
      permissionDenied: Boolean(json.permissionDenied),
      projectId: json.projectId,
      databaseId: json.databaseId,
      collection: json.collection,
      error: json.error,
      agents: Array.isArray(json.agents) ? json.agents : [],
    };
  } catch {
    return {
      ok: false,
      configured: false,
      error: 'Unable to reach Cerebus roster service.',
      agents: [],
    };
  }
}

export async function saveCerebusProjectConfig(payload: {
  projectId: string;
  databaseId: string;
  collection: string;
}): Promise<FetchCerebusRosterResult> {
  try {
    const res = await fetch('/api/cerebus/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as Partial<FetchCerebusRosterResult>;
    return {
      ok: res.ok && Boolean(json.ok),
      configured: Boolean(json.configured),
      configSource: json.configSource,
      permissionDenied: Boolean(json.permissionDenied),
      projectId: json.projectId,
      databaseId: json.databaseId,
      collection: json.collection,
      error: json.error,
      agents: Array.isArray(json.agents) ? json.agents : [],
    };
  } catch {
    return {
      ok: false,
      configured: false,
      error: 'Unable to save Cerebus project configuration.',
      agents: [],
    };
  }
}

export async function clearCerebusProjectConfig(): Promise<FetchCerebusRosterResult> {
  try {
    const res = await fetch('/api/cerebus/config', {
      method: 'DELETE',
    });
    const json = (await res.json()) as Partial<FetchCerebusRosterResult>;
    return {
      ok: res.ok && Boolean(json.ok),
      configured: Boolean(json.configured),
      configSource: json.configSource,
      permissionDenied: Boolean(json.permissionDenied),
      projectId: json.projectId,
      databaseId: json.databaseId,
      collection: json.collection,
      error: json.error,
      agents: Array.isArray(json.agents) ? json.agents : [],
    };
  } catch {
    return {
      ok: false,
      configured: false,
      error: 'Unable to disconnect Cerebus project.',
      agents: [],
    };
  }
}
