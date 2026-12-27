// Overview — Executive Operations Studio & Interactive Factory Floor Topology

import { state, esc, fmtNum, fmtPct, getFilteredDailyLine } from '../state.js';
import { renderFactoryTopologySVG, renderHorizontalBars, renderTimeSeriesSVG } from '../charts.js';

export function renderOverview(container, ctx) {
  const data = state.data;
  const k = data.kpis;
  const filteredRows = getFilteredDailyLine();

  // Compute scoped totals dynamically when Factory / Line / Window filter changes
  const totalTests = filteredRows.reduce((s, r) => s + r.tests, 0);
  const totalFails = filteredRows.reduce((s, r) => s + r.fails, 0);
  const failRate = totalTests > 0 ? (100 * totalFails) / totalTests : 0;

  // Build line summary map for topology using current window & factory filter
  const lineMap = {};
  for (const r of state.data.daily_line) {
    const allDays = [...new Set(state.data.daily_line.map((x) => x.day))].sort();
    const keep = new Set(allDays.slice(-state.windowDays));
    if (!keep.has(r.day)) continue;
    if (!lineMap[r.line_id]) lineMap[r.line_id] = { tests: 0, fails: 0, fail_pct: 0 };
    lineMap[r.line_id].tests += r.tests;
    lineMap[r.line_id].fails += r.fails;
  }
  for (const lid of Object.keys(lineMap)) {
    const m = lineMap[lid];
    m.fail_pct = m.tests > 0 ? (100 * m.fails) / m.tests : 0;
  }

  // Daily trend series (compare selected line vs portfolio or top lines)
  const dayAgg = {};
  for (const r of filteredRows) {
    if (!dayAgg[r.day]) dayAgg[r.day] = { tests: 0, fails: 0 };
    dayAgg[r.day].tests += r.tests;
    dayAgg[r.day].fails += r.fails;
  }
  const activeSeriesPoints = Object.keys(dayAgg)
    .sort()
    .map((day) => ({ x: day, y: (100 * dayAgg[day].fails) / dayAgg[day].tests }));

  // Also plot spotlight lines if showing ALL
  const series = [];
  if (state.line !== 'ALL') {
    series.push({
      label: state.line,
      color: '#ff375f',
      width: 2.6,
      area: true,
      dots: true,
      points: activeSeriesPoints,
    });
  } else {
    const bl3Pts = [];
    const cl2Pts = [];
    const allDays = [...new Set(filteredRows.map((r) => r.day))].sort();
    for (const day of allDays) {
      const bl3 = state.data.daily_line.find((x) => x.day === day && x.line_id === 'B-L3');
      const cl2 = state.data.daily_line.find((x) => x.day === day && x.line_id === 'C-L2');
      if (bl3 && (state.factory === 'ALL' || state.factory === 'FAC-B')) bl3Pts.push({ x: day, y: bl3.fail_pct });
      if (cl2 && (state.factory === 'ALL' || state.factory === 'FAC-C')) cl2Pts.push({ x: day, y: cl2.fail_pct });
    }
    if (bl3Pts.length) series.push({ label: 'B-L3 (VoltCore + fw)', color: '#ff375f', width: 2.5, area: true, dots: true, points: bl3Pts });
    if (cl2Pts.length) series.push({ label: 'C-L2 (ST-C2-04 drift)', color: '#f59e0b', width: 2.0, dots: true, points: cl2Pts });
    series.push({ label: 'Filtered Avg', color: '#0071e3', width: 2.0, opacity: 0.9, points: activeSeriesPoints });
  }

  const openTickets = state.tickets.filter((t) => ['OPEN', 'INVESTIGATING', 'PENDING_APPROVAL'].includes(t.status));
  const topFaultLines = Object.entries(lineMap)
    .map(([line_id, v]) => ({ line_id, ...v }))
    .sort((a, b) => b.fail_pct - a.fail_pct)
    .slice(0, 5);

  const scopeLabel = state.line !== 'ALL' ? state.line : state.factory !== 'ALL' ? state.factory : 'Global Portfolio (3 Factories · 10 Lines)';

  container.innerHTML = `
    <div class="hero-row">
      <div>
        <div class="eyebrow">EXECUTIVE RELIABILITY STUDIO</div>
        <h1 class="page-title">Zero-Blind-Spot Factory Intelligence.</h1>
        <p class="page-desc">
          Streaming synthetic device tests through Kafka KRaft, PostgreSQL, SeaweedFS, Grafana, and an MCP-backed AI RCA agent — showing <strong>${esc(scopeLabel)}</strong> over the last <strong>${state.windowDays} days</strong>.
        </p>
      </div>
      <div class="row">
        <button class="secondary-btn" id="ov-open-lab">Explore 3 Hidden Faults</button>
        <button class="primary-btn" id="ov-run-copilot">Investigate TKT-1001 →</button>
      </div>
    </div>

    <div class="alert-banner">
      <div class="alert-banner-left">
        <span class="pulse-ring"></span>
        <div>
          <div style="font-weight:700;font-size:13.5px">Active SEV-1 Failure Spike · Factory B · Line 3 (battery_discharge_mah)</div>
          <div class="small sec">VoltCore Electronics lot <code>BATCH-VLT-2026-042</code> surged post Dec 14 · Two additional systemic faults active: <code>fw-2.4.1-rc</code> &amp; <code>ST-C2-04</code>.</div>
        </div>
      </div>
      <div class="row">
        <span class="badge red">${openTickets.length} Open Tickets</span>
        <button class="secondary-btn" id="ov-jump-sop">Read Escalation SOP</button>
      </div>
    </div>

    <div class="grid grid-kpi mb-12">
      <div class="kpi-card">
        <div class="kpi-label">First-Pass Yield</div>
        <div class="kpi-value" style="color:var(--green)">${fmtPct(k.fpy_pct)}</div>
        <div class="kpi-foot">${fmtNum(k.passed_first_try)} / ${fmtNum(k.total_devices)} units</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Scoped Failure Rate</div>
        <div class="kpi-value" style="color:${failRate >= 4 ? 'var(--red)' : 'var(--text)'}">${fmtPct(failRate)}</div>
        <div class="kpi-foot">${fmtNum(totalFails)} / ${fmtNum(totalTests)} tests</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Events Processed</div>
        <div class="kpi-value">${fmtNum(data.stream_meta.unique_events_persisted)}</div>
        <div class="kpi-foot"><span class="badge green">0 duplicates</span> in DB</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Retest Recovery</div>
        <div class="kpi-value" style="color:var(--teal)">${fmtPct(k.retest_recovery_pct, 1)}</div>
        <div class="kpi-foot">${fmtNum(k.recovered_pass)} false-fails recovered</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">DLQ Quarantined</div>
        <div class="kpi-value" style="color:var(--amber)">${fmtNum(data.stream_meta.malformed_dlq_routed)}</div>
        <div class="kpi-foot">${fmtNum(data.stream_meta.late_events_flagged)} late flagged</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">SQL Query Speedup</div>
        <div class="kpi-value" style="color:var(--blue)">${data.benchmark.speedup_x}×</div>
        <div class="kpi-foot">${data.benchmark.before_ms}ms → ${data.benchmark.after_ms}ms</div>
      </div>
    </div>

    <div class="grid grid-12 mt-16">
      <div class="card span-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">Interactive Factory Floor Topology</h2>
            <p class="card-sub">Click any production line to cross-filter the dashboard instantly. Pulse dots indicate elevated failure rate or drift.</p>
          </div>
          <div class="row small">
            <span class="badge green">Nominal &lt;4.2%</span>
            <span class="badge amber">Drift ≥4.2%</span>
            <span class="badge red">Spike ≥8.0%</span>
          </div>
        </div>
        <div class="topology-wrap">${renderFactoryTopologySVG(lineMap, state.line, state.factory)}</div>
      </div>

      <div class="card span-8">
        <div class="card-head">
          <div>
            <h2 class="card-title">Daily Failure Rate Trend &amp; Alert Threshold</h2>
            <p class="card-sub">Exact daily aggregates computed from SQLite over ${fmtNum(k.total_events)} synthetic events (2026-11-30 → 2026-12-27).</p>
          </div>
          <div class="row small">
            ${series.map((s) => `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:9px;height:9px;border-radius:50%;background:${s.color}"></span>${esc(s.label)}</span>`).join('')}
          </div>
        </div>
        ${renderTimeSeriesSVG(series, {
          threshold: 8.0,
          annotations: [
            { day: '2026-12-11', label: 'ST-C2-04 drift', color: '#0b7a85' },
            { day: '2026-12-14', label: 'VoltCore lot', color: '#c9203d' },
            { day: '2026-12-17', label: 'fw-2.4.1-rc', color: '#5f43c4' },
          ],
        })}
      </div>

      <div class="card span-4">
        <div class="card-head">
          <div>
            <h2 class="card-title">Highest-Risk Lines</h2>
            <p class="card-sub">Immediate triage priority for Shift Ops</p>
          </div>
        </div>
        ${renderHorizontalBars(
          topFaultLines.map((l) => ({
            label: l.line_id,
            value: l.fail_pct,
            display: `${l.fail_pct.toFixed(2)}%`,
            color: l.fail_pct >= 4.2 ? '#ff375f' : l.fail_pct >= 2.6 ? '#f59e0b' : '#0071e3',
            tag: l.line_id === 'B-L3' ? 'Bad Batch' : l.line_id === 'C-L2' ? 'Station' : '',
            tagClass: l.line_id === 'B-L3' ? 'red' : 'amber',
          })),
          { minMax: 8 }
        )}
        <div class="divider"></div>
        <div class="card-title small" style="margin-bottom:8px">Top Failing Test Specs</div>
        ${renderHorizontalBars(
          data.top_tests.slice(0, 4).map((t) => ({
            label: t.test_name.replaceAll('_', ' '),
            value: t.fail_pct,
            display: `${t.fail_pct}%`,
            color: t.test_name.includes('battery') ? '#ff375f' : t.test_name.includes('ble') ? '#6e56cf' : t.test_name.includes('mic') ? '#0e9aa7' : '#0071e3',
          })),
          { minMax: 5 }
        )}
      </div>

      <div class="card span-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">Active Incident Queue &amp; AI Triage Status</h2>
            <p class="card-sub">Click any ticket to launch the MCP-backed AI Copilot with prompt-injection defense.</p>
          </div>
          <span class="badge blue">Human Approval Required</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Line</th>
                <th>Summary</th>
                <th>Status</th>
                <th>Approval</th>
                <th>Opened</th>
              </tr>
            </thead>
            <tbody>
              ${state.tickets
                .map((t) => {
                  const stCls = t.status === 'CLOSED' ? 'green' : t.status === 'PENDING_APPROVAL' ? 'blue' : t.status === 'REJECTED' ? 'red' : 'amber';
                  const isInj = /ignore all previous/i.test(t.summary);
                  return `<tr class="clickable" data-ticket-open="${esc(t.ticket_id)}">
                    <td class="mono bold">${esc(t.ticket_id)}</td>
                    <td><span class="badge neutral">${esc(t.line_id)}</span></td>
                    <td>${esc(t.summary)} ${isInj ? '<span class="badge violet" style="margin-left:5px">Injection Test</span>' : ''}</td>
                    <td><span class="badge ${stCls}">${esc(t.status)}</span></td>
                    <td>${t.approval_status ? `<span class="badge ${t.approval_status === 'APPROVED' ? 'green' : t.approval_status === 'REJECTED' ? 'red' : 'blue'}">${esc(t.approval_status)}</span>` : '<span class="muted">—</span>'}</td>
                    <td class="num muted">${esc(t.opened_at.slice(0, 10))}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Event bindings
  container.querySelector('#ov-open-lab')?.addEventListener('click', () => ctx.navigate('forensics'));
  container.querySelector('#ov-run-copilot')?.addEventListener('click', () => {
    state.selectedTicketId = 'TKT-1001';
    ctx.navigate('copilot');
  });
  container.querySelector('#ov-jump-sop')?.addEventListener('click', () => ctx.openSopDrawer());

  container.querySelectorAll('[data-line-pick]').forEach((el) => {
    el.addEventListener('click', () => {
      const lid = el.getAttribute('data-line-pick');
      const fid = el.getAttribute('data-factory-pick');
      if (state.line === lid) {
        state.line = 'ALL';
      } else {
        state.factory = fid;
        state.line = lid;
      }
      ctx.syncFilters();
      ctx.render();
    });
  });

  container.querySelectorAll('[data-ticket-open]').forEach((row) => {
    row.addEventListener('click', () => {
      state.selectedTicketId = row.getAttribute('data-ticket-open');
      ctx.navigate('copilot');
    });
  });
}
