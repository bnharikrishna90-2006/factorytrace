// Pure SVG crisp vector charts for FactoryTrace (zero external CDN dependencies)

import { esc } from './state.js';

export function renderTimeSeriesSVG(seriesList, options = {}) {
  const width = options.width || 780;
  const height = options.height || 260;
  const pad = { top: 20, right: 20, bottom: 34, left: 46 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const threshold = options.threshold ?? 8.0;

  const allPoints = seriesList.flatMap((s) => s.points);
  if (!allPoints.length) return `<div class="empty-state">No data in current filter window.</div>`;

  const days = [...new Set(allPoints.map((p) => p.x))].sort();
  const maxY = Math.max(threshold * 1.35, ...allPoints.map((p) => p.y), 6);
  const yMax = Math.ceil(maxY / 2) * 2;

  const xPos = (day) => {
    const idx = days.indexOf(day);
    return pad.left + (days.length === 1 ? innerW / 2 : (idx / (days.length - 1)) * innerW);
  };
  const yPos = (val) => pad.top + innerH - (val / yMax) * innerH;

  // Grid ticks
  const yTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= yTicks; i++) {
    const v = (yMax / yTicks) * i;
    const y = yPos(v);
    gridSvg += `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="var(--border)" stroke-dasharray="${i === 0 ? '' : '3 4'}"/>`;
    gridSvg += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--text-muted)">${v.toFixed(0)}%</text>`;
  }

  // X labels (show ~6 evenly spaced)
  const step = Math.max(1, Math.ceil(days.length / 6));
  let xSvg = '';
  days.forEach((d, idx) => {
    if (idx % step === 0 || idx === days.length - 1) {
      xSvg += `<text x="${xPos(d)}" y="${height - 10}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">${d.slice(5)}</text>`;
    }
  });

  // Threshold alert line
  const ty = yPos(threshold);
  const threshSvg = threshold <= yMax
    ? `<line x1="${pad.left}" y1="${ty}" x2="${width - pad.right}" y2="${ty}" stroke="#ff375f" stroke-width="1.4" stroke-dasharray="5 5" opacity="0.8"/>
       <text x="${width - pad.right - 4}" y="${ty - 5}" text-anchor="end" font-size="10" font-weight="600" fill="#ff375f">SEV-2 Alert (${threshold}%)</text>`
    : '';

  // Series paths + optional area for primary line
  let pathsSvg = '';
  seriesList.forEach((s, si) => {
    const pts = s.points.sort((a, b) => a.x.localeCompare(b.x));
    if (!pts.length) return;
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xPos(p.x).toFixed(1)},${yPos(p.y).toFixed(1)}`).join(' ');
    if (s.area && pts.length > 1) {
      const areaD = `${d} L${xPos(pts[pts.length - 1].x).toFixed(1)},${(pad.top + innerH).toFixed(1)} L${xPos(pts[0].x).toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`;
      pathsSvg += `<path d="${areaD}" fill="${s.color}" opacity="0.09"/>`;
    }
    pathsSvg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || (si === 0 ? 2.4 : 1.7)}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.opacity ?? 1}"/>`;
    if (s.dots) {
      pts.forEach((p) => {
        if (p.y >= threshold || s.allDots) {
          pathsSvg += `<circle cx="${xPos(p.x).toFixed(1)}" cy="${yPos(p.y).toFixed(1)}" r="${p.y >= threshold ? 3.8 : 2.6}" fill="${s.color}" stroke="var(--surface)" stroke-width="1.4"><title>${esc(s.label)} · ${p.x}: ${p.y.toFixed(2)}%</title></circle>`;
        }
      });
    }
  });

  // Event vertical annotation markers
  let annSvg = '';
  (options.annotations || []).forEach((a) => {
    if (days.includes(a.day)) {
      const ax = xPos(a.day);
      annSvg += `<line x1="${ax}" y1="${pad.top}" x2="${ax}" y2="${pad.top + innerH}" stroke="${a.color || 'var(--text-muted)'}" stroke-width="1" stroke-dasharray="2 3" opacity="0.65"/>`;
      annSvg += `<text x="${ax + 3}" y="${pad.top + 10}" font-size="9.5" font-weight="600" fill="${a.color || 'var(--text-muted)'}">${esc(a.label)}</text>`;
    }
  });

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="display:block;overflow:visible">
    ${gridSvg}
    ${annSvg}
    ${threshSvg}
    ${pathsSvg}
    ${xSvg}
  </svg>`;
}

export function renderHorizontalBars(items, options = {}) {
  const maxVal = Math.max(...items.map((i) => i.value), options.minMax || 1);
  return `<div style="display:flex;flex-direction:column;gap:10px">
    ${items
      .map((item) => {
        const pct = Math.max(2, (item.value / maxVal) * 100);
        const color = item.color || 'var(--blue)';
        return `<div>
          <div class="row-between small" style="margin-bottom:4px">
            <span style="font-weight:600;color:var(--text)">${esc(item.label)} ${item.tag ? `<span class="badge ${item.tagClass || 'neutral'}" style="margin-left:4px">${esc(item.tag)}</span>` : ''}</span>
            <span class="num bold" style="color:${color}">${esc(item.display ?? item.value)}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div>
        </div>`;
      })
      .join('')}
  </div>`;
}

export function renderFactoryTopologySVG(lineSummaryMap, selectedLine, factoryFilter) {
  // Minimalist Apple blueprint of 3 factories (Austin, Bengaluru, Cork) and 10 lines
  const facs = [
    { id: 'FAC-A', name: 'Austin Hub', sub: 'USA · 3 lines', x: 18, lines: ['A-L1', 'A-L2', 'A-L3'] },
    { id: 'FAC-B', name: 'Bengaluru Campus', sub: 'India · 4 lines', x: 300, lines: ['B-L1', 'B-L2', 'B-L3', 'B-L4'] },
    { id: 'FAC-C', name: 'Cork Center', sub: 'Ireland · 3 lines', x: 582, lines: ['C-L1', 'C-L2', 'C-L3'] },
  ];

  const colorFor = (pct) => {
    if (pct >= 8.0) return { stroke: '#ff375f', fill: 'rgba(255,55,95,0.12)', text: '#c9203d', dot: '#ff375f', label: 'SPIKE' };
    if (pct >= 4.2) return { stroke: '#f59e0b', fill: 'rgba(245,158,11,0.12)', text: '#b35c00', dot: '#f59e0b', label: 'DRIFT' };
    return { stroke: '#30d158', fill: 'rgba(48,209,88,0.10)', text: '#167c3c', dot: '#30d158', label: 'OK' };
  };

  let body = '';
  facs.forEach((f) => {
    const dim = factoryFilter !== 'ALL' && factoryFilter !== f.id ? 0.32 : 1;
    body += `<g opacity="${dim}">
      <rect x="${f.x}" y="12" width="260" height="226" rx="18" fill="var(--bg-subtle)" stroke="var(--border)" stroke-width="1"/>
      <text x="${f.x + 16}" y="38" font-size="13.5" font-weight="700" fill="var(--text)">${esc(f.name)}</text>
      <text x="${f.x + 16}" y="54" font-size="11" fill="var(--text-muted)">${esc(f.id)} · ${esc(f.sub)}</text>`;

    f.lines.forEach((lid, idx) => {
      const m = lineSummaryMap[lid] || { fail_pct: 0, tests: 0, fails: 0 };
      const c = colorFor(m.fail_pct);
      const y = 70 + idx * 41;
      const isSel = selectedLine === lid;
      const isSpike = m.fail_pct >= 4.2;
      body += `<g class="line-node ${isSel ? 'selected' : ''}" data-line-pick="${lid}" data-factory-pick="${f.id}">
        <rect class="node-rect" x="${f.x + 14}" y="${y}" width="232" height="33" rx="10" fill="var(--surface)" stroke="${isSel ? 'var(--blue)' : c.stroke}" stroke-width="${isSel ? 2.4 : 1.15}"/>
        <circle class="${isSpike ? 'pulse-dot' : ''}" cx="${f.x + 29}" cy="${y + 16.5}" r="4.5" fill="${c.dot}"/>
        <text x="${f.x + 41}" y="${y + 20.5}" font-size="12" font-weight="700" fill="var(--text)">${lid}</text>
        <text x="${f.x + 92}" y="${y + 20.5}" font-size="10.5" fill="var(--text-muted)">${(m.tests / 1000).toFixed(1)}k tests</text>
        <rect x="${f.x + 186}" y="${y + 7}" width="50" height="19" rx="9" fill="${c.fill}"/>
        <text x="${f.x + 211}" y="${y + 20}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${c.text}">${m.fail_pct.toFixed(1)}%</text>
      </g>`;
    });

    body += `</g>`;
  });

  return `<svg viewBox="0 0 860 250" width="100%" style="display:block;max-height:265px">${body}</svg>`;
}

export function renderRetestSankeySVG(recoveryRows) {
  // Highlight top 4 retest recovery station pairs visually
  const top = recoveryRows.slice(0, 5);
  if (!top.length) return `<div class="empty-state">No retest recovery data found.</div>`;

  const w = 680;
  const h = 230;
  let svg = `
    <text x="16" y="20" font-size="10.5" font-weight="700" fill="var(--text-muted)">FAILED PRIMARY STATION</text>
    <text x="340" y="20" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-muted)">RETEST RECOVERY RATE</text>
    <text x="${w - 16}" y="20" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-muted)">SIBLING RETEST STATION</text>
  `;
  top.forEach((r, idx) => {
    const y = 48 + idx * 37;
    const isHigh = r.recovery_rate_pct >= 80;
    const color = isHigh ? '#30d158' : r.recovery_rate_pct >= 50 ? '#f59e0b' : '#ff375f';
    const thick = Math.max(3, Math.min(12, r.retested_devices / 35));
    svg += `
      <rect x="16" y="${y - 12}" width="128" height="25" rx="8" fill="var(--bg-subtle)" stroke="var(--border)"/>
      <text x="80" y="${y + 4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--text)">${esc(r.failed_station)}</text>

      <path d="M144,${y} C260,${y} 420,${y} ${w - 144},${y}" fill="none" stroke="${color}" stroke-width="${thick}" opacity="0.28"/>
      <path d="M144,${y} C260,${y} 420,${y} ${w - 144},${y}" fill="none" stroke="${color}" stroke-width="1.8" stroke-dasharray="5 5" class="packet-flow"/>

      <rect x="242" y="${y - 11}" width="196" height="22" rx="11" fill="var(--surface)" stroke="${color}" stroke-width="1"/>
      <text x="340" y="${y + 3.5}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${color}">${r.recovery_rate_pct}% PASS · ${r.recovered_pass}/${r.retested_devices}</text>

      <rect x="${w - 144}" y="${y - 12}" width="128" height="25" rx="8" fill="var(--bg-subtle)" stroke="var(--border)"/>
      <text x="${w - 80}" y="${y + 4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--text)">${esc(r.retest_station)}</text>
    `;
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="display:block">${svg}</svg>`;
}
