import { columns, metaRows, summary, type ExportCtx } from './model';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const LOGO = `<svg width="44" height="44" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#10bfe2"/><stop offset="1" stop-color="#7148ff"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="#070b14"/><path d="M32 7 53.6 19.5v25L32 57 10.4 44.5v-25z" fill="none" stroke="url(#g)" stroke-width="3"/><path d="M32 32 L32 16 A16 16 0 0 1 45.9 24 Z" fill="url(#g)" opacity=".6"/><circle cx="32" cy="32" r="10" fill="none" stroke="url(#g)" stroke-width="2" opacity=".75"/><circle cx="32" cy="32" r="3.2" fill="#2ff5a0"/></svg>`;

/**
 * Self-contained report document (no external assets). The same template is saved as .html
 * and rendered to PDF by the desktop shell, so both always look identical.
 */
export function reportHtml(c: ExportCtx): string {
  const { t, n } = c;
  const cols = columns(t, c.fields);
  const s = summary(c.hosts);
  const meta = metaRows(c).slice(0, 4);
  const cell = (key: string, v: unknown, h: (typeof c.hosts)[number]) => {
    if (v === undefined || v === '') return '<span class="dim">—</span>';
    if (key === 'status') return `<span class="pill ${h.status === 'online' ? 'on' : 'off'}">${esc(v)}</span>`;
    if (key === 'ip')
      return `<span class="ltr">${esc(v)}</span>${h.isGateway ? ` <span class="tag gw">${esc(t('tag.gateway'))}</span>` : ''}${h.isSelf ? ` <span class="tag self">${esc(t('tag.self'))}</span>` : ''}`;
    if (key === 'vendor' && h.macRandomized) return `<span class="rand">${esc(v)}</span>`;
    if (key === 'latency') return `<span class="ltr">${esc(typeof v === 'number' ? n(v, v < 10 ? 1 : 0) : v)}</span>`;
    return esc(v);
  };

  return `<!doctype html>
<html lang="${esc(c.lang)}" dir="${c.rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Super IP Scanner ${esc(c.meta.info.version)}">
<title>${esc(t('report.title'))} · ${esc(c.meta.range)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 12mm 14mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; background: #eef2f8; color: #0d1830; font: 13px/1.5 'Segoe UI', system-ui, -apple-system, 'Noto Sans', 'Malgun Gothic', 'Microsoft YaHei UI', 'Yu Gothic UI', Tahoma, sans-serif; }
  .page { max-width: 1180px; margin: 28px auto; background: #fff; border-radius: 18px; overflow: hidden; box-shadow: 0 30px 70px -30px rgba(20, 36, 80, .35); }
  .band { height: 5px; background: linear-gradient(90deg, #10bfe2, #4a78ff 55%, #7148ff); }
  header { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 26px 32px 22px; border-bottom: 1px solid #e3e9f3; }
  .brand { display: flex; align-items: center; gap: 14px; }
  .wordmark { font-weight: 800; letter-spacing: .16em; font-size: 15px; }
  .wordmark b { color: #3e6cf5; }
  .tagline { font: 600 9.5px/1 ui-monospace, Consolas, monospace; letter-spacing: .2em; color: #64728f; margin-top: 5px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: -.01em; text-align: end; }
  .sub { color: #64728f; font-size: 12px; text-align: end; margin-top: 2px; }
  .meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0; border-bottom: 1px solid #e3e9f3; }
  .meta div { padding: 14px 32px; border-inline-end: 1px solid #e3e9f3; }
  .meta div:last-child { border-inline-end: 0; }
  .k { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; color: #64728f; }
  .v { display: block; font-size: 14px; font-weight: 600; margin-top: 3px; }
  .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; padding: 20px 32px 6px; }
  .tile { border: 1px solid #e3e9f3; border-radius: 14px; padding: 12px 16px; background: linear-gradient(180deg, #fff, #f8fafd); }
  .tile b { display: block; font: 700 24px/1.1 ui-monospace, Consolas, monospace; }
  .tile span { font-size: 12px; color: #64728f; }
  .tile.ok b { color: #0b9467; } .tile.off b { color: #b36a00; } .tile.rand b { color: #b5179e; } .tile.all b { color: #3e6cf5; }
  h2 { margin: 18px 32px 10px; font-size: 14px; letter-spacing: .02em; }
  table { width: calc(100% - 64px); margin: 0 32px 24px; border-collapse: separate; border-spacing: 0; font-size: 12.5px; }
  th { text-align: start; font-size: 10.5px; letter-spacing: .06em; color: #fff; background: #3e6cf5; padding: 9px 10px; font-weight: 600; }
  th:first-child { border-start-start-radius: 9px; border-end-start-radius: 9px; }
  th:last-child { border-start-end-radius: 9px; border-end-end-radius: 9px; }
  td { padding: 8px 10px; border-bottom: 1px solid #e9eef6; vertical-align: middle; }
  tr:nth-child(even) td { background: #f8fafd; }
  tr { break-inside: avoid; }
  thead { display: table-header-group; }
  .mono, .ltr { font-family: ui-monospace, Consolas, monospace; direction: ltr; unicode-bidi: isolate; }
  .dim { color: #a2adc2; }
  .pill { display: inline-block; padding: 1px 9px; border-radius: 99px; font-size: 11.5px; font-weight: 600; white-space: nowrap; }
  .pill.on { color: #0b9467; background: rgba(11, 148, 103, .1); }
  .pill.off { color: #b36a00; background: rgba(179, 106, 0, .1); }
  .tag { display: inline-block; font: 700 9px/1.6 ui-monospace, Consolas, monospace; letter-spacing: .06em; padding: 0 6px; border-radius: 4px; vertical-align: 1px; }
  .tag.gw { color: #0790b4; background: rgba(7, 144, 180, .1); }
  .tag.self { color: #5a3bf0; background: rgba(90, 59, 240, .1); }
  .rand { color: #b5179e; font-weight: 600; }
  footer { display: flex; justify-content: space-between; gap: 16px; padding: 14px 32px 20px; border-top: 1px solid #e3e9f3; color: #8a96ad; font-size: 11px; }
  [lang='ar'] .k, [lang='fa'] .k, [lang='ar'] th, [lang='fa'] th { letter-spacing: 0; font-size: 12px; }
  /* Arabic script must not be letter-spaced or set in a Latin monospace (breaks letter joining). */
  [dir='rtl'] .tag { font: 700 10.5px/1.6 'Segoe UI', Tahoma, 'Noto Sans Arabic', sans-serif; letter-spacing: 0; }
  /* Each data cell takes its direction from its own content, so Latin vendor names keep their punctuation order. */
  td { unicode-bidi: plaintext; }
  [dir='rtl'] td { text-align: right; }
  @media print {
    body { background: #fff; }
    .page { margin: 0; max-width: none; border-radius: 0; box-shadow: none; }
    header, .meta div, .tiles, h2, footer { padding-left: 0; padding-right: 0; }
    .meta div { padding-inline: 14px; }
    .meta div:first-child { padding-inline-start: 0; }
    table { width: 100%; margin: 0 0 16px; }
    h2 { margin-left: 0; margin-right: 0; }
  }
</style>
</head>
<body>
<main class="page">
  <div class="band"></div>
  <header>
    <div class="brand" lang="en" dir="ltr">${LOGO}<div><div class="wordmark">SUPER <b>IP</b> SCANNER</div><div class="tagline">NETWORK INTELLIGENCE SUITE</div></div></div>
    <div><h1>${esc(t('report.title'))}</h1><div class="sub"><span class="ltr">${esc(c.meta.range)}</span></div></div>
  </header>
  <section class="meta">
    ${meta.map(([k, v], i) => `<div><span class="k">${esc(k)}</span><span class="v${i === 1 || i === 3 ? ' ltr' : ''}">${esc(v)}</span></div>`).join('')}
  </section>
  <section class="tiles">
    <div class="tile all"><b>${n(s.devices)}</b><span>${esc(t('stats.found'))}</span></div>
    <div class="tile ok"><b>${n(s.online)}</b><span>${esc(t('stats.online'))}</span></div>
    <div class="tile off"><b>${n(s.offline)}</b><span>${esc(t('stats.offline'))}</span></div>
    <div class="tile rand"><b>${n(s.randomMac)}</b><span>${esc(t('stats.random'))}</span></div>
  </section>
  <h2>${esc(t('report.devices'))}</h2>
  <table>
    <thead><tr>${cols.map((col) => `<th>${esc(col.label)}</th>`).join('')}</tr></thead>
    <tbody>
      ${c.hosts.map((h) => `<tr>${cols.map((col) => `<td${col.mono ? ' class="mono"' : ''}>${cell(col.key, col.get(h), h)}</td>`).join('')}</tr>`).join('\n      ')}
    </tbody>
  </table>
  <footer><span>${esc(t('report.generatedBy', { v: c.meta.info.version }))}</span><span>${esc(t('footer.notice'))}</span></footer>
</main>
</body>
</html>
`;
}
