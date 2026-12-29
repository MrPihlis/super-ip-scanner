import os from 'node:os';
import path from 'node:path';
import { mkdirSync, appendFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { inSubnet, isPrivateIPv4, isValidIPv4 } from './net/ip.js';
import { listInterfaces } from './net/system.js';
import { policy } from './errors.js';

/** Bump when the Terms change — users are asked to accept again. */
export const TERMS_VERSION = '2026-12-10';
const CONSENT_TTL_MS = 60 * 60_000;

export const dataDir = process.env.SIP_DATA_DIR ?? path.join(os.homedir(), '.super-ip-scanner');
const auditFile = path.join(dataDir, 'audit.jsonl');
const stateFile = path.join(dataDir, 'state.json');
const ensureDir = () => mkdirSync(dataDir, { recursive: true });

interface State {
  termsAcceptedVersion?: string;
  termsAcceptedAt?: string;
  termsLang?: string;
}
function readState(): State {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8')) as State;
  } catch {
    return {};
  }
}

export function termsStatus() {
  const s = readState();
  return { version: TERMS_VERSION, accepted: s.termsAcceptedVersion === TERMS_VERSION, acceptedAt: s.termsAcceptedAt };
}

export function acceptTerms(lang?: string) {
  ensureDir();
  const at = new Date().toISOString();
  writeFileSync(stateFile, JSON.stringify({ ...readState(), termsAcceptedVersion: TERMS_VERSION, termsAcceptedAt: at, termsLang: lang }, null, 2));
  audit('terms.accepted', { version: TERMS_VERSION, lang });
  return termsStatus();
}

/**
 * Local, append-only audit trail (JSON Lines). Never transmitted anywhere — it lets the
 * operator show what was scanned, when, and under which authorization statement.
 */
export function audit(action: string, details: Record<string, unknown>) {
  try {
    ensureDir();
    const entry = { ts: new Date().toISOString(), action, user: os.userInfo().username, host: os.hostname(), ...details };
    appendFileSync(auditFile, JSON.stringify(entry) + '\n');
  } catch {
    /* logging must never crash the engine */
  }
}

export function readAudit(limit = 200): unknown[] {
  if (!existsSync(auditFile)) return [];
  const lines = readFileSync(auditFile, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-limit).reverse().map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return { raw: l };
    }
  });
}

export function requireTerms() {
  if (!termsStatus().accepted) throw policy('termsRequired');
}

/** Port-scan / ping targets must be private and inside a subnet this machine is directly attached to. */
export function assertLocalTarget(ip: string) {
  if (!isValidIPv4(ip)) throw policy('invalidIp', { ip });
  if (!isPrivateIPv4(ip)) throw policy('notPrivate', { ip });
  if (ip.startsWith('127.')) return;
  if (!listInterfaces().some((i) => inSubnet(ip, i.address, i.prefix))) throw policy('notLocalSubnet', { ip });
}

interface Consent {
  id: string;
  ip: string;
  expiresAt: number;
}
const consents = new Map<string, Consent>();

/**
 * The UI shows the authorization statement in the user's language; the exact text the user
 * confirmed is stored verbatim in the audit log together with the language.
 */
export function grantConsent(ip: string, body: { acknowledged?: unknown; statement?: unknown; lang?: unknown; purpose?: unknown }) {
  requireTerms();
  assertLocalTarget(ip);
  const statement = typeof body.statement === 'string' ? body.statement.trim().slice(0, 600) : '';
  if (body.acknowledged !== true || statement.length < 30) throw policy('consentRequired');
  const c: Consent = { id: randomUUID(), ip, expiresAt: Date.now() + CONSENT_TTL_MS };
  consents.set(c.id, c);
  audit('portscan.authorized', {
    target: ip,
    consentId: c.id,
    lang: typeof body.lang === 'string' ? body.lang.slice(0, 10) : undefined,
    statement,
    purpose: typeof body.purpose === 'string' ? body.purpose.slice(0, 200) : undefined,
  });
  return { consentId: c.id, expiresAt: c.expiresAt };
}

export function checkConsent(ip: string, consentId: unknown) {
  const c = typeof consentId === 'string' ? consents.get(consentId) : undefined;
  if (!c || c.ip !== ip || c.expiresAt < Date.now()) throw policy('consentMissing');
}
