import { kindLabel, osLabel, statusLabel, vendorLabel } from '../ui';
import { columns, metaRows, summary, type ExportCtx } from './model';
import { zip } from './zip';
import { reportHtml } from './report';

export function toCsv(c: ExportCtx): string {
  const cols = columns(c.t, c.fields);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.map((col) => esc(col.label)).join(','), ...c.hosts.map((h) => cols.map((col) => esc(col.get(h))).join(','))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function toJson(c: ExportCtx): string {
  const { t } = c;
  const data = {
    generator: { name: 'Super IP Scanner', version: c.meta.info.version },
    report: { createdAt: c.createdAt.toISOString(), language: c.lang },
    scan: {
      range: c.meta.range,
      startedAt: new Date(c.meta.startedAt).toISOString(),
      finishedAt: c.meta.finishedAt ? new Date(c.meta.finishedAt).toISOString() : undefined,
      durationMs: Math.round(c.meta.durationMs),
      fields: c.fields,
    },
    computer: { hostname: c.meta.info.hostname, platform: c.meta.info.platform },
    summary: summary(c.hosts),
    devices: c.hosts.map((h) => ({
      ip: h.ip,
      mac: h.mac?.toUpperCase(),
      macRandomized: !!h.macRandomized,
      hostname: h.hostname,
      names: h.names,
      vendor: h.mac ? vendorLabel(t, h) : undefined,
      vendorFull: h.vendorFull,
      vendorSource: h.vendorSource,
      deviceType: h.type && { value: h.type.value, label: kindLabel(t, h.type.value), confidence: h.type.confidence },
      os: h.os && { value: h.os.value, label: osLabel(t, h.os.value), confidence: h.os.confidence },
      status: h.status === 'online' ? 'online' : 'offline',
      statusLabel: statusLabel(t, h),
      latencyMs: h.status === 'online' ? h.latencyMs : undefined,
      ttl: h.ttl,
      isGateway: !!h.isGateway,
      isSelf: !!h.isSelf,
      upnp: h.upnp,
    })),
  };
  return JSON.stringify(data, null, 2) + '\n';
}

const xml = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function colName(i: number) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** A real .xlsx workbook: title, scan summary, then a frozen, filterable, styled device table. */
export function toXlsx(c: ExportCtx): Uint8Array {
  const cols = columns(c.t, c.fields);
  const SHEET = 'Super IP Scanner';
  const rows: string[] = [];
  let r = 0;
  const str = (ref: string, v: unknown, s = 0) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const row = (cells: string, extra = '') => rows.push(`<row r="${++r}"${extra}>${cells}</row>`);

  row(str('A1', c.t('report.title'), 1), ' ht="26" customHeight="1"');
  for (const [k, v] of metaRows(c)) row(str(`A${r + 1}`, k, 3) + str(`B${r + 1}`, v));
  row('');
  const head = r + 1;
  row(cols.map((col, i) => str(`${colName(i)}${head}`, col.label, 2)).join(''), ' ht="20" customHeight="1"');
  for (const h of c.hosts) {
    const n = r + 1;
    row(
      cols
        .map((col, i) => {
          const v = col.get(h);
          const ref = `${colName(i)}${n}`;
          if (v === undefined || v === '') return `<c r="${ref}" s="4"/>`;
          return col.num && typeof v === 'number' ? `<c r="${ref}" s="5"><v>${v}</v></c>` : str(ref, v, 4);
        })
        .join(''),
    );
  }
  const last = Math.max(r, head);
  const lastCol = colName(cols.length - 1);

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${lastCol}${last}"/>
<sheetViews><sheetView workbookViewId="0"${c.rtl ? ' rightToLeft="1"' : ''}><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols.map((col, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 ? Math.max(col.width, 26) : col.width}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
<autoFilter ref="A${head}:${lastCol}${last}"/>
</worksheet>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>
<fonts count="4">
<font><sz val="11"/><color rgb="FF0D1830"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="16"/><color rgb="FF0D1830"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF33425F"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3E6CF5"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD9E0EC"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  return zip([
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${SHEET}'!$A$${head}:$${lastCol}$${last}</definedName></definedNames></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', data: sheet },
    { name: 'xl/styles.xml', data: styles },
  ]);
}

export { reportHtml };
