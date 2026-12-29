import os from 'node:os';
import { Job } from './job.js';
import { parseTargets, intToIp, compareIp, inSubnet } from './net/ip.js';
import { ping } from './net/ping.js';
import { probeTcp } from './net/tcp.js';
import { ArpNudger, readArpTable } from './net/arp.js';
import { analyzeMac, lookupVendor, normalizeMac } from './net/mac.js';
import { getDefaultGateway, listInterfaces } from './net/system.js';
import { cleanHostname, mdnsReverse, netbiosQuery, reverseDns } from './net/names.js';
import { fetchUpnpDescription, ssdpDiscover } from './net/ssdp.js';
import { limiter, pool, sleep } from './net/exec.js';
import { FINGERPRINT_PORTS, guessOS, guessType } from './fingerprint.js';
import { AppError } from './errors.js';
import type { Host, InfoField, ScanRequest } from './types.js';

/* Tuning — LAN round-trips are a few ms; generous enough for Wi-Fi clients in power-save. */
const SWEEP_CONCURRENCY = 256;
const PING_TIMEOUT = 650;
const PING_RETRY_TIMEOUT = 800;
const TCP_TIMEOUT = 400;
// Liveness ports. Deliberately NOT 62078: iOS keeps that port as a wake-on-wireless port, so probing it
// wakes a phone whose screen is off and makes it look online. Sleeping devices must read as offline.
const DISCOVERY_PORTS = [445, 139, 80, 443];
/** Ports that must never be probed on a device that is not awake (they wake it up). */
const WAKE_PORTS = new Set([62078]);
const ENRICH_CONCURRENCY = 48;
const FP_TIMEOUT = 350;

export type ScanPhase = 'starting' | 'discovery' | 'arp' | 'enrich' | 'done' | 'cancelled' | 'error';

type SsdpMap = Map<string, { server?: string; location?: string }>;

/**
 * Pipeline:
 *  t=0   ARP "nudge" burst to every target + SSDP M-SEARCH + gateway lookup (all parallel)
 *  t=0   ICMP + TCP sweep, 128 hosts at a time; each live host is enriched immediately
 *  t≈0.7 first ARP-cache read → firewalled hosts appear with their MAC
 *  end   final ARP read → MACs, vendors and type/OS inference complete
 * A /24 typically finishes in ~2–3 s instead of waiting phase after phase.
 */
export class ScanJob extends Job {
  readonly fields: Set<InfoField>;
  readonly targets: string[];
  hosts = new Map<string, Host>();
  phase: ScanPhase = 'starting';
  progress = { done: 0, total: 0 };
  finishedAt?: number;
  errorCode?: { code: string; params: Record<string, string | number> };

  constructor(readonly request: ScanRequest) {
    super();
    this.fields = new Set(request.fields);
    this.targets = parseTargets(request.range).map(intToIp); // throws AppError on invalid / public ranges
    this.progress.total = this.targets.length;
  }

  snapshot() {
    return {
      id: this.id,
      range: this.request.range,
      fields: [...this.fields],
      phase: this.phase,
      progress: this.progress,
      startedAt: this.createdAt,
      finishedAt: this.finishedAt,
      error: this.errorCode,
      hosts: [...this.hosts.values()].sort((a, b) => compareIp(a.ip, b.ip)),
    };
  }

  private setPhase(p: ScanPhase) {
    this.phase = p;
    this.send('phase', { phase: p, progress: this.progress });
  }

  private upsert(ip: string, patch: Partial<Host>) {
    const now = Date.now();
    const prev = this.hosts.get(ip);
    const h: Host = { ...(prev ?? { ip, status: 'online', firstSeen: now }), ...patch, lastSeen: now } as Host;
    this.hosts.set(ip, h);
    this.send('host', h);
    return h;
  }

  async run() {
    try {
      const ifaces = listInterfaces();
      const self = new Map(ifaces.map((i) => [i.address, i]));
      const targetSet = new Set(this.targets);
      const f = this.fields;
      const needEnrich = f.size > 0;
      const wantUpnp = f.has('hostname') || f.has('type') || f.has('os') || f.has('vendor');

      const gatewayP = getDefaultGateway();
      const ssdpP: Promise<SsdpMap> = wantUpnp ? ssdpDiscover(ifaces.filter((i) => !i.virtual).map((i) => i.address), 1500) : Promise.resolve(new Map());

      // MACs / gateway are only final after the sweep; enrichment waits on this before inferring.
      let resolveL2!: () => void;
      const layer2Ready = new Promise<void>((r) => (resolveL2 = r));

      const runEnrich = limiter(ENRICH_CONCURRENCY);
      const enrichJobs: Promise<void>[] = [];
      const scheduled = new Set<string>();
      let enriched = 0;
      const schedule = (ip: string) => {
        if (!needEnrich || scheduled.has(ip) || this.signal.aborted) return;
        scheduled.add(ip);
        enrichJobs.push(
          runEnrich(async () => {
            if (this.signal.aborted) return;
            await this.enrich(ip, ssdpP, layer2Ready);
            enriched++;
            if (this.phase === 'enrich') this.send('progress', (this.progress = { done: enriched, total: scheduled.size }));
          }),
        );
      };

      /* Liveness confirmation: one ICMP echo per *found* host (TTL + latency), never per dead address. */
      const runConfirm = limiter(48);
      const confirms: Promise<void>[] = [];
      const answered = new Map<string, number>(); // ip → TCP latency
      const confirming = new Set<string>();
      const confirm = (ip: string) => {
        if (confirming.has(ip)) return;
        confirming.add(ip);
        confirms.push(
          runConfirm(async () => {
            let p = await ping(ip, PING_TIMEOUT);
            // One lost echo must not mark an awake device offline: retry once before deciding.
            if (!p.alive && !answered.has(ip)) p = await ping(ip, PING_RETRY_TIMEOUT);
            const tcp = answered.get(ip);
            const online = p.alive || tcp !== undefined;
            this.upsert(ip, { status: online ? 'online' : 'arp-only', ttl: p.ttl, latencyMs: p.timeMs ?? tcp });
            schedule(ip);
          }),
        );
      };

      const mergeArp = (arp: Map<string, string>) => {
        for (const [ip, mac] of arp) {
          if (!targetSet.has(ip) || self.has(ip)) continue;
          const prev = this.hosts.get(ip);
          if (prev?.mac === mac) continue;
          this.upsert(ip, { mac, status: prev?.status ?? 'arp-only', ...macFacts(mac) });
          confirm(ip);
        }
      };

      /* 1 — discovery */
      this.setPhase('discovery');
      for (const [ip, me] of self) {
        if (!targetSet.has(ip)) continue;
        this.upsert(ip, {
          status: 'online', latencyMs: 0, mac: me.mac, isSelf: true,
          hostname: os.hostname(), hostnameSource: 'self', ...(me.mac ? macFacts(me.mac) : {}),
        });
        schedule(ip);
      }
      const others = this.targets.filter((ip) => !self.has(ip));
      // On-link addresses are resolved by ARP; routed ones (other private subnets) need ICMP.
      const onLink = (ip: string) => ifaces.some((i) => inSubnet(ip, i.address, i.prefix));
      const linkTargets = others.filter(onLink);
      const routedTargets = others.filter((ip) => !onLink(ip));

      const t0 = Date.now();
      const nudger = new ArpNudger();
      for (const ip of linkTargets) nudger.nudge(ip);

      let sweepDone = false;
      const arpPolls = (async () => {
        if (!linkTargets.length) return;
        for (const at of [250, 650, 1100]) {
          await sleep(Math.max(0, at - (Date.now() - t0)));
          if (this.signal.aborted) return;
          mergeArp(await readArpTable());
          if (sweepDone) return;
        }
      })();

      let lastTick = 0;
      const tick = () => {
        this.progress.done++;
        if (Date.now() - lastTick > 60 || this.progress.done === this.progress.total) {
          lastTick = Date.now();
          this.send('progress', this.progress);
        }
      };
      this.progress.done = this.targets.length - others.length;
      const tcpAlive = (ip: string) =>
        Promise.all(DISCOVERY_PORTS.map((port) => probeTcp(ip, port, TCP_TIMEOUT))).then(
          (r) => r.filter((x) => x.state !== 'filtered').sort((a, b) => a.timeMs - b.timeMs)[0],
        );

      await Promise.all([
        // on-link: TCP connect (also forces ARP resolution) — no process per address
        pool(linkTargets, SWEEP_CONCURRENCY, async (ip) => {
          const t = await tcpAlive(ip);
          if (t) {
            answered.set(ip, t.timeMs);
            const prev = this.hosts.get(ip);
            // A TCP answer is proof of life even if an earlier ICMP check (from the ARP poll) got none.
            if (!prev || prev.status !== 'online') this.upsert(ip, { status: 'online', latencyMs: prev?.latencyMs ?? t.timeMs });
            confirm(ip);
          }
          tick();
        }, this.signal),
        // routed private subnets: classic ICMP + TCP sweep
        pool(routedTargets, 64, async (ip) => {
          const [p, t] = await Promise.all([ping(ip, PING_TIMEOUT), tcpAlive(ip)]);
          if (p.alive || t) {
            this.upsert(ip, { status: 'online', ttl: p.ttl, latencyMs: p.timeMs ?? t?.timeMs });
            schedule(ip);
          }
          tick();
        }, this.signal),
      ]);
      sweepDone = true;
      await arpPolls;
      if (this.signal.aborted) {
        nudger.close();
        resolveL2();
        return this.finish('cancelled');
      }

      /* 2 — final layer-2 pass: one more nudge for still-silent addresses, then the last cache read */
      this.setPhase('arp');
      if (linkTargets.length) {
        for (const ip of linkTargets) if (!this.hosts.has(ip)) nudger.nudge(ip);
        await sleep(200);
        mergeArp(await readArpTable());
      }
      nudger.close();
      await Promise.all(confirms);
      const gateway = await gatewayP;
      if (gateway && this.hosts.has(gateway)) this.upsert(gateway, { isGateway: true });
      resolveL2();

      /* 3 — wait for in-flight enrichment */
      if (needEnrich) {
        this.progress = { done: enriched, total: scheduled.size };
        this.setPhase('enrich');
        await Promise.all(enrichJobs);
      }
      this.finish(this.signal.aborted ? 'cancelled' : 'done');
    } catch (e) {
      this.errorCode = e instanceof AppError ? { code: e.code, params: e.params } : { code: 'internal', params: { msg: String((e as Error).message) } };
      this.finish('error');
    }
  }

  private async enrich(ip: string, ssdpP: Promise<SsdpMap>, layer2Ready: Promise<void>) {
    const f = this.fields;
    const wantNames = f.has('hostname') || f.has('type') || f.has('os');
    const wantFp = f.has('type') || f.has('os');
    const isSelf = !!this.hosts.get(ip)?.isSelf;
    const awake = this.hosts.get(ip)?.status === 'online';
    const patch: Partial<Host> = {};

    // Network probes that do not depend on the MAC run right away, in parallel.
    const [dnsName, nb, mdns, hintPorts] = await Promise.all([
      wantNames && !isSelf ? reverseDns(ip, 1000) : undefined,
      wantNames && !isSelf ? netbiosQuery(ip, 800) : undefined,
      wantNames && !isSelf ? mdnsReverse(ip, 800) : undefined,
      wantFp && !isSelf
        ? Promise.all(FINGERPRINT_PORTS.filter((p) => awake || !WAKE_PORTS.has(p)).map((p) => probeTcp(ip, p, FP_TIMEOUT).then((r) => (r.state === 'open' ? p : 0)))).then((r) => r.filter(Boolean))
        : undefined,
    ]);
    if (wantNames && !isSelf) {
      patch.names = {
        dns: dnsName ? cleanHostname(dnsName) : undefined,
        netbios: nb?.name,
        workgroup: nb?.workgroup,
        mdns: mdns ? cleanHostname(mdns) : undefined,
      };
      const pick =
        (patch.names.mdns && { n: patch.names.mdns, s: 'mdns' as const }) ||
        (patch.names.netbios && { n: patch.names.netbios, s: 'netbios' as const }) ||
        (patch.names.dns && { n: patch.names.dns, s: 'dns' as const });
      if (pick) Object.assign(patch, { hostname: pick.n, hostnameSource: pick.s });
    }
    if (hintPorts) patch.hintPorts = hintPorts;

    const hit = (await ssdpP).get(ip);
    if (hit) {
      patch.upnp = { server: hit.server };
      if (hit.location) Object.assign(patch.upnp, await fetchUpnpDescription(ip, hit.location, 1500));
      if (!patch.hostname && patch.upnp.friendlyName) {
        patch.hostname = patch.upnp.friendlyName;
        patch.hostnameSource = 'upnp';
      }
    }

    // Inference needs the final MAC/vendor/gateway facts.
    await layer2Ready;
    let h = this.hosts.get(ip)!;
    if (!h.mac && nb?.mac) {
      const mac = normalizeMac(nb.mac);
      if (mac) Object.assign(patch, { mac }, macFacts(mac));
    }
    if (h.isSelf) delete patch.hostname;
    if (!h.vendor && !patch.vendor && !h.macRandomized && patch.upnp?.manufacturer) {
      Object.assign(patch, { vendor: patch.upnp.manufacturer, vendorFull: patch.upnp.manufacturer, vendorSource: 'upnp' });
    }
    h = { ...h, ...patch };
    if (f.has('os')) patch.os = guessOS(h);
    if (f.has('type')) patch.type = guessType(h);
    this.upsert(ip, patch);
  }

  private finish(phase: ScanPhase) {
    this.finished = true;
    this.finishedAt = Date.now();
    this.phase = phase;
    this.send('done', this.snapshot());
    this.emit('finished');
  }
}

/** Vendor + randomization facts derived from a MAC address (UI localizes the labels). */
export function macFacts(mac: string): Partial<Host> {
  const a = analyzeMac(mac);
  if (a.virtual) return { macRandomized: false, vendor: a.virtual, vendorFull: a.virtual, vendorSource: 'virtual' };
  if (a.randomized) return { macRandomized: true, vendor: undefined, vendorFull: undefined, vendorSource: 'randomized' };
  const v = lookupVendor(mac);
  return v
    ? { macRandomized: false, vendor: v.short, vendorFull: v.full, vendorSource: 'oui' }
    : { macRandomized: false, vendor: undefined, vendorSource: 'unknown' };
}
