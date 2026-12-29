import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ScanJob } from './scanner.js';
import { PortScanJob, PORTSCAN_MAX_CONCURRENCY, PORTSCAN_MAX_RATE } from './portscan.js';
import { Job, JobRegistry } from './job.js';
import { ping } from './net/ping.js';
import { getDefaultGateway, listInterfaces } from './net/system.js';
import { vendorDbSize } from './net/mac.js';
import { PRESETS } from './services.js';
import { AppError, policy } from './errors.js';
import { acceptTerms, assertLocalTarget, audit, checkConsent, grantConsent, readAudit, requireTerms, termsStatus, TERMS_VERSION } from './legal.js';
import { ALL_FIELDS, type InfoField, type PortPreset } from './types.js';

export const VERSION = '1.1.0';

export interface ServerOptions {
  port?: number;
  /** Folder with the built UI (apps/web/dist). */
  webRoot?: string;
  token?: string;
  /** Development: fixed token "dev" and CORS for the Vite dev server. */
  dev?: boolean;
}

export interface RunningServer {
  url: string;
  port: number;
  token: string;
  close: () => Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

/**
 * Local-only HTTP + Server-Sent-Events API used by the desktop window. It binds to 127.0.0.1,
 * requires a per-launch random token and rejects non-loopback Host headers (DNS rebinding).
 */
export async function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const token = opts.token ?? (opts.dev ? 'dev' : randomBytes(18).toString('base64url'));
  const tokenBuf = Buffer.from(token);
  const scans = new JobRegistry<ScanJob>();
  const portScans = new JobRegistry<PortScanJob>();
  let activePortScan: PortScanJob | undefined;

  const authed = (req: http.IncomingMessage, url: URL) => {
    const b = Buffer.from((req.headers['x-sip-token'] as string | undefined) ?? url.searchParams.get('token') ?? '');
    return b.length === tokenBuf.length && timingSafeEqual(b, tokenBuf);
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const headers: Record<string, string> = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    const origin = req.headers.origin;
    if (opts.dev && origin && /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(origin)) {
      Object.assign(headers, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'content-type, x-sip-token',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        Vary: 'Origin',
      });
    }
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    try {
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host ?? '')) throw new AppError('badHost', {}, 421);
      if (req.method === 'OPTIONS') {
        res.writeHead(204, headers);
        return res.end();
      }
      if (!url.pathname.startsWith('/api/')) return await serveStatic(url.pathname, res, headers);
      if (url.pathname === '/api/health') return json(200, { ok: true, version: VERSION });
      if (!authed(req, url)) throw new AppError('unauthorized', {}, 401);

      const body = req.method === 'POST' ? await readJson(req) : {};
      const p = url.pathname;
      let m: RegExpMatchArray | null;

      if (p === '/api/info' && req.method === 'GET') {
        return json(200, {
          version: VERSION,
          platform: process.platform,
          hostname: os.hostname(),
          interfaces: listInterfaces(),
          gateway: await getDefaultGateway(),
          vendorDbEntries: vendorDbSize(),
          terms: termsStatus(),
          presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { count: v.ports().length }])),
          limits: { concurrency: PORTSCAN_MAX_CONCURRENCY, rate: PORTSCAN_MAX_RATE },
        });
      }
      if (p === '/api/terms/accept' && req.method === 'POST') {
        if (body.version !== TERMS_VERSION) throw new AppError('termsVersion', {}, 409);
        return json(200, acceptTerms(typeof body.lang === 'string' ? body.lang : undefined));
      }
      if (p === '/api/audit' && req.method === 'GET') return json(200, readAudit());

      /* ---- discovery scan ---- */
      if (p === '/api/scans' && req.method === 'POST') {
        requireTerms();
        const fields = (Array.isArray(body.fields) ? body.fields : []).filter((f: unknown): f is InfoField => ALL_FIELDS.includes(f as InfoField));
        const job = scans.add(new ScanJob({ range: String(body.range ?? ''), fields }));
        audit('discovery.started', { range: job.request.range, hosts: job.targets.length, fields });
        job.once('finished', () => audit('discovery.finished', { range: job.request.range, found: job.hosts.size, phase: job.phase, ms: (job.finishedAt ?? Date.now()) - job.createdAt }));
        void job.run();
        return json(201, { id: job.id, total: job.targets.length });
      }
      if ((m = p.match(/^\/api\/scans\/([\w-]+)\/(events|cancel)$/))) {
        const job = scans.get(m[1]);
        if (!job) throw new AppError('notFound', {}, 404);
        if (m[2] === 'cancel') return job.cancel(), json(200, { ok: true });
        return stream(req, res, job, headers);
      }

      /* ---- ping ---- */
      if (p === '/api/ping' && req.method === 'GET') {
        const ip = url.searchParams.get('ip') ?? '';
        assertLocalTarget(ip);
        const count = Math.min(Math.max(Number(url.searchParams.get('count') ?? 10) || 10, 1), 100);
        return pingStream(req, res, ip, count, headers);
      }

      /* ---- authorized port scan ---- */
      if (p === '/api/consent' && req.method === 'POST') return json(200, grantConsent(String(body.ip ?? ''), body));
      if (p === '/api/portscans' && req.method === 'POST') {
        requireTerms();
        const ip = String(body.ip ?? '');
        const preset = String(body.preset ?? 'quick') as PortPreset;
        if (!(preset in PRESETS)) throw new AppError('badPreset');
        assertLocalTarget(ip);
        checkConsent(ip, body.consentId);
        if (preset === 'full' && body.confirmFull !== true) throw policy('fullConfirm');
        if (activePortScan && !activePortScan.finished) throw new AppError('oneAtATime', { ip: activePortScan.ip }, 429);
        const job = portScans.add(new PortScanJob(ip, preset));
        activePortScan = job;
        audit('portscan.started', { target: ip, preset, ports: job.ports.length, consentId: body.consentId });
        job.once('finished', () => audit('portscan.finished', { target: ip, status: job.status, open: job.open.map((o) => o.port) }));
        void job.run();
        return json(201, { id: job.id, total: job.ports.length });
      }
      if ((m = p.match(/^\/api\/portscans\/([\w-]+)\/(events|cancel)$/))) {
        const job = portScans.get(m[1]);
        if (!job) throw new AppError('notFound', {}, 404);
        if (m[2] === 'cancel') return job.cancel(), json(200, { ok: true });
        return stream(req, res, job, headers);
      }
      throw new AppError('notFound', {}, 404);
    } catch (e) {
      const err = e instanceof AppError ? e : new AppError('internal', { msg: (e as Error).message }, 500);
      if (!res.headersSent) json(err.status, { error: err.message, code: err.code, params: err.params });
      else res.end();
    }
  });

  async function serveStatic(pathname: string, res: http.ServerResponse, headers: Record<string, string>) {
    if (!opts.webRoot) throw new AppError('notFound', {}, 404);
    const root = path.resolve(opts.webRoot);
    let file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (!file.startsWith(root)) throw new AppError('forbidden', {}, 403);
    const st = await stat(file).catch(() => undefined);
    if (!st || st.isDirectory()) file = path.join(root, 'index.html');
    const ext = path.extname(file);
    let data: Buffer | string = await readFile(file);
    if (ext === '.html') {
      // The window gets its per-launch token injected; nothing else can read it (same-origin).
      data = data.toString('utf8').replace('</head>', `<script>window.__SIP__=${JSON.stringify({ token })}</script></head>`);
    }
    res.writeHead(200, {
      ...headers,
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    });
    res.end(data);
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, port, token, close: () => new Promise((r) => server.close(() => r())) };
}

function readJson(req: http.IncomingMessage): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 64 * 1024) {
        reject(new AppError('tooLarge', {}, 413));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new AppError('badJson'));
      }
    });
  });
}

function openSse(res: http.ServerResponse, headers: Record<string, string>) {
  res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
  res.write('retry: 2000\n\n');
  return (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function stream(req: http.IncomingMessage, res: http.ServerResponse, job: Job, headers: Record<string, string>) {
  const send = openSse(res, headers);
  send('snapshot', job.snapshot());
  if (job.finished) {
    send('done', job.snapshot());
    return res.end();
  }
  const onEvent = ({ event, data }: { event: string; data: unknown }) => send(event, data);
  const onFinish = () => setTimeout(() => res.end(), 50);
  job.on('event', onEvent);
  job.once('finished', onFinish);
  const ka = setInterval(() => res.write(': ka\n\n'), 15000);
  req.on('close', () => {
    clearInterval(ka);
    job.off('event', onEvent);
    job.off('finished', onFinish);
  });
}

async function pingStream(req: http.IncomingMessage, res: http.ServerResponse, ip: string, count: number, headers: Record<string, string>) {
  const send = openSse(res, headers);
  let closed = false;
  req.on('close', () => (closed = true));
  for (let seq = 1; seq <= count && !closed; seq++) {
    const started = Date.now();
    const r = await ping(ip, 1500);
    send('reply', { seq, ...r, at: Date.now() });
    const wait = 1000 - (Date.now() - started);
    if (seq < count && wait > 0) await new Promise((r2) => setTimeout(r2, wait));
  }
  send('done', {});
  res.end();
}
