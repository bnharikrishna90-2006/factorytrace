// Zero-dependency pure-JS Office Open XML (.xlsx) multi-sheet Excel generator!
// Generates a genuine standards-compliant ZIP archive containing 4 styled Excel worksheets.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function xmlEsc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function colLetter(n) {
  let s = '';
  let x = n + 1;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function buildSheetXml(rows, headerStyle = true) {
  const rowXml = rows
    .map((cells, rIdx) => {
      const cellsXml = cells
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          const styleAttr = headerStyle && rIdx === 0 ? ' s="1"' : '';
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          if (val && typeof val === 'object' && val.formula) {
            return `<c r="${ref}"${styleAttr}><f>${xmlEsc(val.formula)}</f></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${xmlEsc(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

function buildZipStore(files) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = enc.encode(f.content);
    const crc = crc32(dataBytes);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x599b, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, dataBytes);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x599b, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadFactoryTraceXlsx(data) {
  const k = data.kpis;
  const lineSummary = data.line_summary || [];

  // Sheet 1: Executive Summary
  const summaryRows = [
    ['Factory', 'Factory Name', 'Line', 'Total Tests', 'Failed Tests', 'Failure Rate (%)', 'Retests', 'Late Events'],
    ...lineSummary.map((r) => [r.factory_id, r.factory_name, r.line_id, r.tests, r.fails, r.fail_pct, r.retests, r.late_events]),
    ['ALL', 'Portfolio Total', 'ALL LINES', { formula: `SUM(D2:D${lineSummary.length + 1})` }, { formula: `SUM(E2:E${lineSummary.length + 1})` }, k.fail_rate_pct, { formula: `SUM(G2:G${lineSummary.length + 1})` }, { formula: `SUM(H2:H${lineSummary.length + 1})` }],
  ];

  // Sheet 2: Line x Test Pivot Matrix
  const pivotRaw = data.line_test_pivot || [];
  const tests = [...new Set(pivotRaw.map((r) => r.test_name))].sort();
  const lines = [...new Set(pivotRaw.map((r) => r.line_id))].sort();
  const pMap = new Map(pivotRaw.map((r) => [`${r.line_id}|${r.test_name}`, r.fail_pct]));
  const pivotRows = [
    ['Line ID', ...tests],
    ...lines.map((lid) => [lid, ...tests.map((tn) => pMap.get(`${lid}|${tn}`) ?? 0)]),
  ];

  // Sheet 3: Faults (Batch + Firmware + Station)
  const faultRows = [
    ['Dimension', 'Entity', 'Supplier / Context', 'Test Name', 'Total Tests', 'Failed Tests', 'Failure Rate (%)'],
    ...(data.batch_matrix || [])
      .filter((r) => r.test_name === 'battery_discharge_mah')
      .map((r) => ['Supplier Batch', r.batch_id, r.component_supplier, r.test_name, r.tests, r.fails, r.fail_pct]),
    ...(data.firmware_matrix || [])
      .filter((r) => r.test_name === 'ble_pairing_ms')
      .map((r) => ['Firmware', r.firmware_version, 'Global rollout', r.test_name, r.tests, r.fails, r.fail_pct]),
    ...(data.station_matrix || [])
      .slice(0, 8)
      .map((r) => ['Station', r.station_id, `Line ${r.line_id}`, 'audio_mic_snr_db', r.tests, r.fails, r.mic_snr_fail_pct]),
  ];

  // Sheet 4: Data Quality & Privacy
  const dqRows = [
    ['Metric', 'Measured Value', 'Notes'],
    ['Random Seed', data.seed, 'Deterministic rebuild via python3 -m simulator'],
    ['Unique Events Persisted', data.stream_meta.unique_events_persisted, 'Zero duplicate event_ids in database'],
    ['First-Pass Yield (%)', k.fpy_pct, `${k.passed_first_try} / ${k.total_devices} devices`],
    ['Duplicates Deduplicated', data.stream_meta.duplicates_deduplicated, 'Blocked by event_id primary key'],
    ['Late / Out-of-Order Events', data.stream_meta.late_events_flagged, 'Delayed 4-18h behind tested_at'],
    ['Malformed Events → DLQ', data.stream_meta.malformed_dlq_routed, 'Routed to factory.test-results.dlq'],
    ['Raw Operator IDs Stored', k.raw_operator_ids_stored, 'All replaced by HMAC-SHA256 pre-storage'],
    ['SQL Optimization Before (ms)', data.benchmark.before_ms, 'Unindexed full scan'],
    ['SQL Optimization After (ms)', data.benchmark.after_ms, `Indexed speedup: ${data.benchmark.speedup_x}x`],
    ['Data Notice', '100% Synthetic', 'Generated by FactoryTrace (B N Harikrishna)'],
  ];

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0071E3"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Executive Summary" sheetId="1" r:id="rId1"/>
    <sheet name="Line x Test Pivot" sheetId="2" r:id="rId2"/>
    <sheet name="Fault Attribution" sheetId="3" r:id="rId3"/>
    <sheet name="Data Quality &amp; Privacy" sheetId="4" r:id="rId4"/>
  </sheets>
</workbook>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const blob = buildZipStore([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rootRels },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: wbRels },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: buildSheetXml(summaryRows) },
    { name: 'xl/worksheets/sheet2.xml', content: buildSheetXml(pivotRows) },
    { name: 'xl/worksheets/sheet3.xml', content: buildSheetXml(faultRows) },
    { name: 'xl/worksheets/sheet4.xml', content: buildSheetXml(dqRows) },
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FactoryTrace_Weekly_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
