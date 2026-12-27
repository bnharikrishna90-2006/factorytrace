// FactoryTrace App Router, Command Palette (Cmd+K), Inspector Drawer, Architecture Modal & Exports

import { state, esc, fmtNum, probeLiveApi, toast } from './state.js';
import { downloadFactoryTraceXlsx } from './xlsx_export.js';
import { renderOverview } from './views/overview.js';
import { renderPipeline, stopPipelineTimer } from './views/pipeline.js';
import { renderForensics } from './views/forensics.js';
import { renderCopilot } from './views/copilot.js';
import { renderEvaluation } from './views/evaluation.js';
import { renderGovernance } from './views/governance.js';

const viewEl = document.getElementById('app-view');
const filterStrip = document.getElementById('filter-strip');
const factorySelect = document.getElementById('filter-factory');
const lineSelect = document.getElementById('filter-line');
const roleSelect = document.getElementById('role-select');

const drawer = document.getElementById('detail-drawer');
const drawerBackdrop = document.getElementById('drawer-backdrop');
const drawerEyebrow = document.getElementById('drawer-eyebrow');
const drawerTitle = document.getElementById('drawer-title');
const drawerBody = document.getElementById('drawer-body');

function openDrawer(eyebrow, title, html) {
  drawerEyebrow.textContent = eyebrow;
  drawerTitle.textContent = title;
  drawerBody.innerHTML = html;
  drawerBackdrop.hidden = false;
  requestAnimationFrame(() => drawer.classList.add('open'));
  drawer.setAttribute('aria-hidden', 'false');
}

function closeDrawer() {
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  setTimeout(() => { drawerBackdrop.hidden = true; }, 240);
}

function openSopDrawer() {
  openDrawer(
    'SOP-001 · ESCALATION PLAYBOOK',
    'Handling a Failure-Spike Alert',
    `
    <div class="comm-box small mb-12"><strong>SLA:</strong> SEV-1 (≥15% fail rate or 3× baseline) → 15 min response · SEV-2 (≥8% or single-station 3× outlier) → 1 hr · SEV-3 (DLQ &gt;2%) → 4 hr.</div>
    <ol class="small sec" style="padding-left:18px;line-height:1.7">
      <li><strong>Rule out pipeline artifact (2 min):</strong> Open <em>Pipeline &amp; Chaos</em>; inspect DLQ rejects, duplicates, and late arrivals.</li>
      <li><strong>Scope blast radius (3 min):</strong> Filter Factory, Line, and Date Window; note affected test spec &amp; device count.</li>
      <li><strong>3-Factor Differential Check (5 min):</strong>
        <br/>• Batch outlier across lines → <em>Bad Supplier Batch</em>
        <br/>• Firmware outlier across factories → <em>Faulty Firmware Rollout</em>
        <br/>• Single station + &gt;80% retest recovery → <em>Miscalibrated Test Station</em></li>
      <li><strong>AI RCA Draft + Human Gate (5 min):</strong> Verify SQL citations and prompt-injection neutrality. Click <em>Approve</em> only as <code>factory_engineer</code> or <code>admin</code>.</li>
      <li><strong>Containment &amp; Dual Comms:</strong> Issue executive summary to Ops Manager + technical brief to Test Engineer.</li>
    </ol>
    <p class="small muted mt-12">Full markdown version saved in <code>docs/sop_failure_spike.md</code>.</p>
    `
  );
}

function openCellInspector(kind, entity, testName) {
  const data = state.data;
  let matchingSerials = [];
  let title = `${entity} · ${testName}`;
  let summary = '';

  if (kind === 'batch') {
    const row = data.batch_matrix.find((r) => r.batch_id === entity && r.test_name === testName);
    summary = row ? `${row.fails} / ${row.tests} failed (${row.fail_pct}%) · Supplier: ${row.component_supplier}` : '';
    matchingSerials = Object.values(data.sample_devices).filter((d) => d.batch_id === entity);
  } else if (kind === 'fw') {
    const row = data.firmware_matrix.find((r) => r.firmware_version === entity && r.test_name === testName);
    summary = row ? `${row.fails} / ${row.tests} failed (${row.fail_pct}%)` : '';
    matchingSerials = Object.values(data.sample_devices).filter((d) => d.events.some((e) => e.firmware_version === entity));
  } else {
    const row = data.station_matrix.find((r) => r.station_id === entity);
    summary = row ? `Station on ${row.line_id} · Total fail rate ${row.fail_pct}% · Mic SNR fail ${row.mic_snr_fail_pct}%` : '';
    matchingSerials = Object.values(data.sample_devices).filter((d) => d.events.some((e) => e.station_id === entity));
  }

  openDrawer(
    `FORENSICS INSPECTOR · ${kind.toUpperCase()}`,
    title,
    `
    <div class="comm-box small mb-12"><strong>Aggregate Signal:</strong> ${esc(summary)}</div>
    <div class="bold small mb-12">Sample Devices via MCP <code>get_device_history</code></div>
    ${matchingSerials.length
      ? matchingSerials
          .slice(0, 3)
          .map((d) => `<div class="comm-box mb-12">
            <div class="row-between mb-12">
              <span class="mono bold">${esc(d.serial_no)}</span>
              <span class="badge neutral">${esc(d.line_id)} · ${esc(d.batch_id)}</span>
            </div>
            ${d.events
              .map((e) => `<div class="row-between small" style="padding:3px 0;border-bottom:1px solid var(--border)">
                <span>${esc(e.test_name)} ${e.is_retest ? '<span class="badge blue">RETEST</span>' : ''}</span>
                <span><code class="muted">${esc(e.station_id)}</code> · <strong style="color:${e.result === 'FAIL' ? 'var(--red)' : 'var(--green)'}">${esc(e.result)}</strong> (${e.measured_value})</span>
              </div>`)
              .join('')}
          </div>`)
          .join('')
      : `<div class="small muted">No pre-sampled serial in compact static bundle for this healthy cell. Run <code>make demo</code> to query all 198,609 serials live from SQLite!</div>`}
    `
  );
}

function openArchModal() {
  const modal = document.getElementById('arch-backdrop');
  document.getElementById('arch-body').innerHTML = `
    <div class="comm-box mb-12">
      <pre style="margin:0;font-family:var(--font-mono);font-size:12px;overflow-x:auto">Simulator (Seed 20261227, 1M+ events)
   │
   ▼  key = serial_no
Apache Kafka (KRaft mode · no ZooKeeper · 3 partitions)
   │
   ▼  validate + HMAC-SHA256(operator_id) + manual offset commit
Python Consumer ──► malformed ──► DLQ (factory.test-results.dlq)
   ├──► Raw JSONL batches ──► SeaweedFS / AWS S3 (HMAC-safe)
   └──► Idempotent UPSERT ──► PostgreSQL 16 (PK = event_id)
                                  ├──► Grafana + Alerts + Excel (.xlsx)
                                  └──► MCP Server (mcp_readonly role + audit_log)
                                          └──► AI RCA Agent (prompt-injection armored)
                                                  └──► Human RBAC Approval Gate</pre>
    </div>
    <div class="grid grid-2 small">
      <div class="comm-box"><strong>Why SeaweedFS over MinIO?</strong> MinIO community edition is no longer actively maintained; SeaweedFS delivers lightweight S3-compatible local storage in Docker Compose.</div>
      <div class="comm-box"><strong>Why KRaft over ZooKeeper?</strong> Apache Kafka KRaft eliminates ZooKeeper operational overhead with a single clean broker/controller quorum.</div>
      <div class="comm-box"><strong>Why Keyed HMAC-SHA256?</strong> Plain hashes of sequential badge IDs (<code>OP-1001</code>) are trivial to reverse. Keyed HMAC with env secret prevents rainbow-table re-identification.</div>
      <div class="comm-box"><strong>Why Draft-Only MCP Write?</strong> Even if ticket text contains adversarial prompt injections, the AI agent physically lacks permission to approve/close tickets or run arbitrary SQL.</div>
    </div>
  `;
  modal.hidden = false;
}

function syncLineOptions() {
  const allowed = state.data.lines.filter((l) => state.factory === 'ALL' || l.factory_id === state.factory);
  if (state.line !== 'ALL' && !allowed.some((l) => l.line_id === state.line)) {
    state.line = 'ALL';
  }
  lineSelect.innerHTML = `<option value="ALL">All Lines (${allowed.length})</option>` + allowed.map((l) => `<option value="${l.line_id}">${l.line_id}</option>`).join('');
  lineSelect.value = state.line;
}

function syncFilters() {
  factorySelect.value = state.factory;
  syncLineOptions();
  document.querySelectorAll('#filter-window button').forEach((b) => {
    b.classList.toggle('active', Number(b.getAttribute('data-days')) === state.windowDays);
  });
}

const ctx = {
  navigate(view) {
    state.view = view;
    window.location.hash = view;
    render();
  },
  syncFilters,
  render,
  openSopDrawer,
  openCellInspector,
};

function render() {
  stopPipelineTimer();
  document.querySelectorAll('.seg-btn').forEach((b) => {
    const active = b.getAttribute('data-view') === state.view;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  filterStrip.style.display = state.view === 'overview' ? 'flex' : 'none';

  switch (state.view) {
    case 'pipeline': renderPipeline(viewEl, ctx); break;
    case 'forensics': renderForensics(viewEl, ctx); break;
    case 'copilot': renderCopilot(viewEl, ctx); break;
    case 'evaluation': renderEvaluation(viewEl, ctx); break;
    case 'governance': renderGovernance(viewEl, ctx); break;
    default: renderOverview(viewEl, ctx); break;
  }
}

// Command Palette
const CMD_ITEMS = [
  { label: 'Overview — Executive Studio', hint: 'View', run: () => ctx.navigate('overview') },
  { label: 'Pipeline & Chaos Lab (Kafka KRaft)', hint: 'View', run: () => ctx.navigate('pipeline') },
  { label: 'Root Cause Lab & 12-Query SQL Workbench', hint: 'View', run: () => ctx.navigate('forensics') },
  { label: 'AI Copilot & 5 MCP Tools', hint: 'View', run: () => ctx.navigate('copilot') },
  { label: '16-Scenario AI Eval Harness', hint: 'View', run: () => ctx.navigate('evaluation') },
  { label: 'Privacy, HMAC Vault, UAT & Resume Card', hint: 'View', run: () => ctx.navigate('governance') },
  { label: 'Inspect Fault #1 · Factory B Line 3 (VoltCore)', hint: 'Fault', run: () => { state.factory = 'FAC-B'; state.line = 'B-L3'; syncFilters(); ctx.navigate('overview'); } },
  { label: 'Test Prompt-Injection Defense (TKT-1005)', hint: 'Security', run: () => { state.selectedTicketId = 'TKT-1005'; ctx.navigate('copilot'); } },
  { label: 'Open Compound Dual-Fault Ticket (TKT-1007)', hint: 'Ticket', run: () => { state.selectedTicketId = 'TKT-1007'; ctx.navigate('copilot'); } },
  { label: 'Inspect Station ST-C2-04 Drift & Retest Recovery', hint: 'Fault', run: () => { state.selectedFaultTab = 'station'; ctx.navigate('forensics'); } },
  { label: 'Download Weekly Excel Report (.xlsx)', hint: 'Export', run: () => { downloadFactoryTraceXlsx(state.data); toast('Downloaded multi-sheet FactoryTrace Excel report (.xlsx)!', 'success'); } },
  { label: 'Open Escalation SOP (SOP-001)', hint: 'Docs', run: () => openSopDrawer() },
  { label: 'Open Architecture Blueprint', hint: 'Diagram', run: () => openArchModal() },
];

function openCmdPalette() {
  const modal = document.getElementById('cmd-backdrop');
  const input = document.getElementById('cmd-input');
  modal.hidden = false;
  input.value = '';
  renderCmdList('');
  setTimeout(() => input.focus(), 20);
}

function renderCmdList(query) {
  const q = query.trim().toLowerCase();
  const list = document.getElementById('cmd-list');
  const hits = CMD_ITEMS.filter((it) => !q || it.label.toLowerCase().includes(q) || it.hint.toLowerCase().includes(q));
  list.innerHTML = hits.length
    ? hits.map((it, idx) => `<button class="cmd-item" data-cmd-idx="${CMD_ITEMS.indexOf(it)}"><span class="small bold">${esc(it.label)}</span><span class="badge neutral">${esc(it.hint)}</span></button>`).join('')
    : `<div class="empty-state">No commands matching “${esc(query)}”.</div>`;
  list.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-cmd-idx'));
      document.getElementById('cmd-backdrop').hidden = true;
      CMD_ITEMS[idx].run();
    });
  });
}

// Theme init
document.documentElement.setAttribute('data-theme', state.theme);
document.getElementById('btn-theme').addEventListener('click', () => {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  localStorage.setItem('ft-theme', state.theme);
  document.documentElement.setAttribute('data-theme', state.theme);
});

// Wire header controls
document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => ctx.navigate(b.getAttribute('data-view'))));
document.getElementById('brand-home').addEventListener('click', (e) => { e.preventDefault(); ctx.navigate('overview'); });
factorySelect.addEventListener('change', () => { state.factory = factorySelect.value; syncLineOptions(); render(); });
lineSelect.addEventListener('change', () => { state.line = lineSelect.value; render(); });
document.querySelectorAll('#filter-window button').forEach((b) => {
  b.addEventListener('click', () => { state.windowDays = Number(b.getAttribute('data-days')); syncFilters(); render(); });
});
document.getElementById('btn-reset-filters').addEventListener('click', () => {
  state.factory = 'ALL'; state.line = 'ALL'; state.windowDays = 28; syncFilters(); render();
});
roleSelect.addEventListener('change', () => {
  state.role = roleSelect.value;
  toast(`Switched active RBAC role to ${roleSelect.options[roleSelect.selectedIndex].text.replace('Role: ', '')}.`, 'info');
  render();
});
document.getElementById('btn-export-xlsx').addEventListener('click', () => {
  downloadFactoryTraceXlsx(state.data);
  toast('Downloaded 4-sheet Excel report (.xlsx) with formulas!', 'success');
});
document.getElementById('btn-live-probe').addEventListener('click', async () => {
  const ok = await probeLiveApi();
  const pill = document.getElementById('engine-pill');
  const lbl = document.getElementById('engine-label');
  if (ok) {
    pill.classList.add('live');
    lbl.textContent = 'Live SQLite API Connected';
    toast('Connected to live local FactoryTrace SQLite API!', 'success');
  } else {
    toast('No live backend on /api/health — running verified 1M-row static bundle. Run `make demo` locally for live API.', 'info');
  }
});
document.getElementById('btn-arch-modal').addEventListener('click', openArchModal);
document.getElementById('btn-footer-arch').addEventListener('click', openArchModal);
document.getElementById('arch-close').addEventListener('click', () => { document.getElementById('arch-backdrop').hidden = true; });
document.getElementById('arch-backdrop').addEventListener('click', (e) => { if (e.target.id === 'arch-backdrop') e.currentTarget.hidden = true; });

document.getElementById('drawer-close').addEventListener('click', closeDrawer);
drawerBackdrop.addEventListener('click', closeDrawer);

document.getElementById('btn-cmd').addEventListener('click', openCmdPalette);
document.getElementById('cmd-input').addEventListener('input', (e) => renderCmdList(e.target.value));
document.getElementById('cmd-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cmd-backdrop') e.currentTarget.hidden = true; });

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdPalette();
  } else if (e.key === 'Escape') {
    document.getElementById('cmd-backdrop').hidden = true;
    document.getElementById('arch-backdrop').hidden = true;
    closeDrawer();
  }
});

// Initial route from hash
const initialHash = window.location.hash.replace('#', '');
if (['overview', 'pipeline', 'forensics', 'copilot', 'evaluation', 'governance'].includes(initialHash)) {
  state.view = initialHash;
}
syncFilters();
render();
