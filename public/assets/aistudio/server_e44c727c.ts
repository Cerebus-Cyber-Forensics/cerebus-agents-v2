import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  clearAdminCerebusConfig,
  fetchCerebusRoster,
  saveAdminCerebusConfig,
  verifyAgentInCerebus,
} from './server/cerebus.ts';

const MTN_BASE = 'https://www.mtn.co.za/api/enterprise';
const SOURCE_IDENTIFIER = 'EBU_ONLINE_PORTAL';
const UPSTREAM_TIMEOUT_MS = 4500;

interface AgentSession {
  token: string;
  agentNumber: string;
  cookies: string;
  xsrfToken: string;
  live: boolean;
  updatedAt: number;
}

interface DemoOtpRecord {
  code: string;
  expiresAt: number;
  channel: string;
  identifier: string;
}

const agentSessions = new Map<string, AgentSession>();
const demoOtpStore = new Map<string, DemoOtpRecord>();

function isValidAgentNumber(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9]{4,9}$/.test(value.trim());
}

function isNonEmptyString(value: unknown, maxLen = 200): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function extractXsrfAndCookies(headers: Headers): { cookies: string; xsrfToken: string } {
  const setCookieHeader = headers.getSetCookie ? headers.getSetCookie() : [];
  const cookiePairs: string[] = [];
  let xsrfToken = '';

  for (const raw of setCookieHeader) {
    const firstPart = raw.split(';')[0]?.trim();
    if (!firstPart) continue;
    cookiePairs.push(firstPart);
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (name.toUpperCase() === 'XSRF-TOKEN') {
        xsrfToken = decodeURIComponent(val);
      }
    }
  }
  return { cookies: cookiePairs.join('; '), xsrfToken };
}

async function fetchUpstream(
  endpointPath: string,
  options: { method: 'GET' | 'POST'; body?: unknown; agentNumber?: string }
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; headers?: Headers }> {
  const session = options.agentNumber ? agentSessions.get(options.agentNumber) : undefined;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'MTN-EBU-Onboarding-Portal/1.0',
  };
  if (options.method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  if (session?.token) {
    headers['Authorization'] = `Bearer ${session.token}`;
  }
  if (session?.cookies) {
    headers['Cookie'] = session.cookies;
  }
  if (session?.xsrfToken) {
    headers['X-XSRF-TOKEN'] = session.xsrfToken;
  }

  try {
    const response = await fetch(`${MTN_BASE}${endpointPath}`, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const text = await response.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = text ? { raw: text.slice(0, 300) } : null;
    }
    return {
      ok: response.ok,
      status: response.status,
      data: parsed,
      headers: response.headers,
    };
  } catch {
    return { ok: false, status: 503, data: null };
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  // Cerebus Ledger: verify a single agent code at Sign Up
  app.post('/api/cerebus/verify-agent', async (req: Request, res: Response) => {
    const rawCode = typeof req.body?.agentCode === 'string' ? req.body.agentCode.trim() : '';
    if (!isValidAgentNumber(rawCode)) {
      res.status(400).json({ ok: false, error: 'Agent code must be 4–9 alphanumeric characters.' });
      return;
    }

    const result = await verifyAgentInCerebus(rawCode);
    if (result.permissionDenied) {
      res.status(403).json({ ok: false, ...result });
      return;
    }
    res.json({ ok: true, ...result });
  });

  // Cerebus Ledger: sync full agent roster into dashboard
  app.get('/api/cerebus/agents', async (req: Request, res: Response) => {
    const limitParam = Number(req.query.limit) || 100;
    const result = await fetchCerebusRoster(limitParam);
    if (result.permissionDenied) {
      res.status(403).json({ ok: false, ...result });
      return;
    }
    res.json({ ok: true, ...result });
  });

  // Cerebus Ledger: save non-secret Project ID / Database / Collection
  app.post('/api/cerebus/config', async (req: Request, res: Response) => {
    const saved = await saveAdminCerebusConfig({
      projectId: req.body?.projectId,
      databaseId: req.body?.databaseId,
      collection: req.body?.collection,
    });
    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error });
      return;
    }

    const roster = await fetchCerebusRoster(100);
    if (roster.permissionDenied) {
      res.status(403).json({ ok: false, ...roster });
      return;
    }
    res.json({ ok: true, ...roster });
  });

  app.delete('/api/cerebus/config', async (_req: Request, res: Response) => {
    await clearAdminCerebusConfig();
    const roster = await fetchCerebusRoster(100);
    res.json({ ok: true, ...roster });
  });

  // Health check for Express proxy + upstream reachability
  app.get('/api/mtn/health', async (_req: Request, res: Response) => {
    const anyLive = Array.from(agentSessions.values()).some((s) => s.live);
    res.json({
      ok: true,
      live: anyLive,
      proxy: 'express',
      timestamp: new Date().toISOString(),
    });
  });

  // 1. Authenticate agent -> GET /v1/authenticate/{agentNumber}/EBU_ONLINE_PORTAL
  app.post('/api/mtn/authenticate', async (req: Request, res: Response) => {
    const rawAgent = typeof req.body?.agentNumber === 'string' ? req.body.agentNumber.trim() : '';
    if (!isValidAgentNumber(rawAgent)) {
      res.status(400).json({ ok: false, error: 'Agent number must be 4–9 alphanumeric characters.' });
      return;
    }

    const upstream = await fetchUpstream(
      `/v1/authenticate/${encodeURIComponent(rawAgent)}/${SOURCE_IDENTIFIER}`,
      { method: 'GET' }
    );

    const token =
      (upstream.data && typeof upstream.data.token === 'string' && upstream.data.token) ||
      (upstream.data &&
        typeof upstream.data.data === 'object' &&
        upstream.data.data !== null &&
        typeof (upstream.data.data as Record<string, unknown>).token === 'string' &&
        ((upstream.data.data as Record<string, unknown>).token as string)) ||
      '';

    if (upstream.ok && token) {
      const { cookies, xsrfToken } = upstream.headers
        ? extractXsrfAndCookies(upstream.headers)
        : { cookies: '', xsrfToken: '' };
      agentSessions.set(rawAgent, {
        token,
        agentNumber: rawAgent,
        cookies,
        xsrfToken,
        live: true,
        updatedAt: Date.now(),
      });
      res.json({
        ok: true,
        live: true,
        authenticated: true,
        agentNumber: rawAgent,
      });
      return;
    }

    // Graceful demo fallback when upstream MTN is unreachable or auth-gated
    agentSessions.set(rawAgent, {
      token: '',
      agentNumber: rawAgent,
      cookies: '',
      xsrfToken: '',
      live: false,
      updatedAt: Date.now(),
    });
    res.json({
      ok: true,
      live: false,
      _mock: true,
      authenticated: true,
      agentNumber: rawAgent,
    });
  });

  // 2. Send or Resend OTP -> POST /v2/send-otp | /v1/resend-otp
  const handleOtpDispatch = (isResend: boolean) => async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const agentNumber = typeof body.agentNumber === 'string' ? body.agentNumber.trim() : '';
    const otpKey = typeof body.otpKey === 'string' ? body.otpKey.trim() : '';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    const notificationType = body.notificationType === 'SMS' ? 'SMS' : 'EMAIL';
    const notificationIdentifier =
      typeof body.notificationIdentifier === 'string' ? body.notificationIdentifier.trim() : '';

    if (
      !isValidAgentNumber(agentNumber) ||
      !isNonEmptyString(otpKey, 64) ||
      !isNonEmptyString(transactionId, 80)
    ) {
      res.status(400).json({ ok: false, error: 'Missing or invalid OTP request parameters.' });
      return;
    }

    const session = agentSessions.get(agentNumber);
    if (session?.live) {
      const upstream = await fetchUpstream(isResend ? '/v1/resend-otp' : '/v2/send-otp', {
        method: 'POST',
        agentNumber,
        body: {
          transactionId,
          sourceIdentifier: SOURCE_IDENTIFIER,
          notificationType,
          notificationIdentifier,
          pinLength: 4,
          otpKey,
          timeToLive: 300,
          messageDetails: body.messageDetails ?? {
            messageId: 'OTP_NOTIF',
            processId: 'OTP_GEN',
          },
        },
      });
      if (upstream.ok) {
        res.json({
          ok: true,
          data: {
            live: true,
            channel: notificationType,
            notificationIdentifier,
            transactionId,
          },
        });
        return;
      }
    }

    // Demo fallback
    const demoCode = '1234';
    demoOtpStore.set(otpKey, {
      code: demoCode,
      expiresAt: Date.now() + 5 * 60 * 1000,
      channel: notificationType,
      identifier: notificationIdentifier,
    });

    res.json({
      ok: true,
      data: {
        live: false,
        otp: demoCode,
        channel: notificationType,
        notificationIdentifier,
        transactionId,
      },
    });
  };

  app.post('/api/mtn/send-otp', handleOtpDispatch(false));
  app.post('/api/mtn/resend-otp', handleOtpDispatch(true));

  // 3. Validate OTP -> POST /v2/validate-otp
  app.post('/api/mtn/validate-otp', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const agentNumber = typeof body.agentNumber === 'string' ? body.agentNumber.trim() : '';
    const otpKey = typeof body.otpKey === 'string' ? body.otpKey.trim() : '';
    const otpReceived = typeof body.otpReceived === 'string' ? body.otpReceived.trim() : '';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';

    if (!isNonEmptyString(otpKey, 64) || !/^\d{4}$/.test(otpReceived)) {
      res.status(400).json({ ok: false, error: 'OTP must be a 4-digit code.' });
      return;
    }

    const session = agentNumber ? agentSessions.get(agentNumber) : undefined;
    if (session?.live) {
      const upstream = await fetchUpstream('/v2/validate-otp', {
        method: 'POST',
        agentNumber,
        body: {
          transactionId,
          sourceIdentifier: SOURCE_IDENTIFIER,
          otpKey,
          otpReceived,
        },
      });
      if (upstream.ok) {
        res.json({
          ok: true,
          data: { live: true, validated: true, statusCode: 0 },
        });
        return;
      }
    }

    const record = demoOtpStore.get(otpKey);
    const validDemo =
      otpReceived !== '0000' &&
      (record ? record.expiresAt > Date.now() && record.code === otpReceived : otpReceived === '1234');

    res.json({
      ok: true,
      data: {
        live: false,
        validated: validDemo,
        statusCode: validDemo ? 0 : 1,
      },
    });
  });

  // 4. Document upload -> POST /wcc/v2/document-upload/
  app.post('/api/mtn/document-upload', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const agentNumber = typeof body.agentNumber === 'string' ? body.agentNumber.trim() : '';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    const docDetails = body.documentDetails ?? {};
    const docType = typeof docDetails.docType === 'string' ? docDetails.docType.slice(0, 40) : 'smartID';
    const fileName =
      typeof docDetails.fileName === 'string' ? docDetails.fileName.slice(0, 180) : 'document.jpg';

    if (!isNonEmptyString(transactionId, 80)) {
      res.status(400).json({ ok: false, error: 'Transaction ID is required.' });
      return;
    }

    const session = agentNumber ? agentSessions.get(agentNumber) : undefined;
    if (session?.live) {
      const upstream = await fetchUpstream('/wcc/v2/document-upload/', {
        method: 'POST',
        agentNumber,
        body: {
          transactionId,
          sourceIdentifier: SOURCE_IDENTIFIER,
          routingIdentifier: 'MOBILE',
          documentDetails: {
            docType,
            fileName,
            documentId: typeof docDetails.documentId === 'string' ? docDetails.documentId : '',
          },
        },
      });
      if (upstream.ok && upstream.data) {
        const inner = (upstream.data.data as Record<string, unknown> | undefined) ?? upstream.data;
        const documentId =
          typeof inner.documentId === 'string'
            ? inner.documentId
            : `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        res.json({ ok: true, data: { live: true, documentId, fileName } });
        return;
      }
    }

    res.json({
      ok: true,
      data: {
        live: false,
        documentId: `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        fileName,
      },
    });
  });

  // 5. Submit user application -> POST /v2/user-application/
  app.post('/api/mtn/user-application', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const agentNumber = typeof body.agentNumber === 'string' ? body.agentNumber.trim() : '';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    const userDetails = body.userDetails;

    if (!isNonEmptyString(transactionId, 80) || typeof userDetails !== 'object' || userDetails === null) {
      res.status(400).json({ ok: false, error: 'Invalid application submission payload.' });
      return;
    }

    const session = agentNumber ? agentSessions.get(agentNumber) : undefined;
    if (session?.live) {
      const upstream = await fetchUpstream('/v2/user-application/', {
        method: 'POST',
        agentNumber,
        body: {
          transactionId,
          sourceSystem: 'Online',
          siteId: SOURCE_IDENTIFIER,
          userDetails,
        },
      });
      if (upstream.ok && upstream.data) {
        const inner = (upstream.data.data as Record<string, unknown> | undefined) ?? upstream.data;
        const applicationReferenceId =
          typeof inner.applicationReferenceId === 'string'
            ? inner.applicationReferenceId
            : `MTN-EBU-${Date.now().toString().slice(-6)}`;
        res.json({
          ok: true,
          data: {
            live: true,
            statusCode: 0,
            applicationReferenceId,
            transactionId,
          },
        });
        return;
      }
    }

    const suffix = crypto.randomInt(100000, 999999);
    res.json({
      ok: true,
      data: {
        live: false,
        statusCode: 0,
        applicationReferenceId: `MTN-DEMO-${suffix}`,
        transactionId,
      },
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`MTN EBU Prepaid server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
