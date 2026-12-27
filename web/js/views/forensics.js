// Root Cause Lab — 3-Fault Atlas, Retest Recovery Flow, 12-Query SQL Workbench & EXPLAIN Benchmark

import { state, esc, fmtNum, toast } from '../state.js';
import { renderRetestSankeySVG } from '../charts.js';

function heatColor(pct) {
  if (pct >= 12) return { bg: 'rgba(255,55,95,0.22)', fg: '#c9203d' };
  if (pct >= 6) return { bg: 'rgba(245,158,11,0.22)', fg: '#b35c00' };
  if (pct >= 3) return { bg: 'rgba(0,113,227,0.12)', fg: '#0071e3' };
  return { bg: 'rgba(48,209,88,0.12)', fg: '#167c3c' };
}

export function renderForensics(container, ctx) {
  const data = state.data;
  const tab = state.selectedFaultTab;
  const bench = data.benchmark;
  const sqlList = data.sql_catalog || [];
  const activeSql = sqlList.find((q) => q.id === state.selectedSqlId) || sqlList[0];

  const tests = ['battery_discharge_mah', 'thermal_impedance_c', 'ble_pairing_ms', 'audio_mic_snr_db', 'display_luminance_nits'];
  const shortTest = (t) => ({
    battery_discharge_mah: 'Battery mAh',
    thermal_impedance_c: 'Thermal °C',
    ble_pairing_ms: 'BLE Pairing',
    audio_mic_snr_db: 'Mic SNR dB',
    display_luminance_nits: 'Luminance',
  }[t] || t);

  // Build selected heatmap content
  let matrixHtml = '';
  if (tab === 'batch') {
    const batches = [...new Set(data.batch_matrix.map((r) => r.batch_id))];
    matrixHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Batch ID &amp; Supplier</th>${tests.map((t) => `<th class="num">${shortTest(t)}</th>`).join('')}</tr></thead>
          <tbody>
            ${batches
              .map((bid) => {
                const sup = data.batch_matrix.find((r) => r.batch_id === bid)?.component_supplier || '';
                const isFault = bid === 'BATCH-VLT-2026-042';
                return `<tr>
                  <td><div class="bold mono small">${esc(bid)} ${isFault ? '<span class="badge red">FAULT #1</span>' : ''}</div><div class="small muted">${esc(sup)}</div></td>
                  ${tests
                    .map((tn) => {
                      const cell = data.batch_matrix.find((r) => r.batch_id === bid && r.test_name === tn);
                      const pct = cell ? cell.fail_pct : 0;
                      const c = heatColor(pct);
                      return `<td><div class="heat-cell" data-inspect="batch|${esc(bid)}|${esc(tn)}" style="background:${c.bg};color:${c.fg}">${pct.toFixed(2)}%</div></td>`;
                    })
                    .join('')}
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
  } else if (tab === 'firmware') {
    const fws = [...new Set(data.firmware_matrix.map((r) => r.firmware_version))];
    matrixHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Firmware Version</th>${tests.map((t) => `<th class="num">${shortTest(t)}</th>`).join('')}</tr></thead>
          <tbody>
            ${fws
              .map((fw) => {
                const isFault = fw === 'fw-2.4.1-rc';
                return `<tr>
                  <td><span class="bold mono">${esc(fw)}</span> ${isFault ? '<span class="badge violet">FAULT #2</span>' : '<span class="badge green">Stable</span>'}</td>
                  ${tests
                    .map((tn) => {
                      const cell = data.firmware_matrix.find((r) => r.firmware_version === fw && r.test_name === tn);
                      const pct = cell ? cell.fail_pct : 0;
                      const c = heatColor(pct);
                      return `<td><div class="heat-cell" data-inspect="fw|${esc(fw)}|${esc(tn)}" style="background:${c.bg};color:${c.fg}">${pct.toFixed(2)}%</div></td>`;
                    })
                    .join('')}
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
  } else {
    const stRows = data.station_matrix.slice(0, 12);
    matrixHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Station</th><th>Line</th><th class="num">Tests</th><th class="num">Mic SNR</th><th class="num">Battery</th><th class="num">BLE</th></tr></thead>
          <tbody>
            ${stRows
              .map((r) => {
                const isFault = r.station_id === 'ST-C2-04';
                const cM = heatColor(r.mic_snr_fail_pct || 0);
                const cB = heatColor(r.battery_fail_pct || 0);
                const cL = heatColor(r.ble_fail_pct || 0);
                return `<tr>
                  <td class="mono bold">${esc(r.station_id)} ${isFault ? '<span class="badge teal">FAULT #3</span>' : ''}</td>
                  <td>${esc(r.line_id)}</td>
                  <td class="num muted">${fmtNum(r.tests)}</td>
                  <td><div class="heat-cell" data-inspect="station|${esc(r.station_id)}|audio_mic_snr_db" style="background:${cM.bg};color:${cM.fg}">${(r.mic_snr_fail_pct || 0).toFixed(2)}%</div></td>
                  <td><div class="heat-cell" data-inspect="station|${esc(r.station_id)}|battery_discharge_mah" style="background:${cB.bg};color:${cB.fg}">${(r.battery_fail_pct || 0).toFixed(2)}%</div></td>
                  <td><div class="heat-cell" data-inspect="station|${esc(r.station_id)}|ble_pairing_ms" style="background:${cL.bg};color:${cL.fg}">${(r.ble_fail_pct || 0).toFixed(2)}%</div></td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  const sqlRows = activeSql?.rows || [];
  const sqlCols = sqlRows.length ? Object.keys(sqlRows[0]) : [];
  const benchMax = Math.max(bench.before_ms, bench.after_ms, 1);

  container.innerHTML = `
    <div class="hero-row">
      <div>
        <div class="eyebrow">WEEK 3 · SQL FORENSICS &amp; FAULT ISOLATION</div>
        <h1 class="page-title">Three Hidden Faults. Zero Guesswork.</h1>
        <p class="page-desc">
          Differential heatmaps separate supplier batch defects, firmware regressions, and miscalibrated test fixtures across <strong>${fmtNum(data.kpis.total_events)}</strong> real rows. Click any cell to inspect device-level evidence.
        </p>
      </div>
    </div>

    <div class="grid grid-3 mb-12">
      <div class="card compact">
        <div class="row-between"><span class="badge red">FAULT #1 · BAD BATCH</span><span class="mono small muted">Since Dec 14</span></div>
        <h3 style="margin:10px 0 4px;font-size:15px">BATCH-VLT-2026-042</h3>
        <div class="small sec">VoltCore Electronics causes battery discharge &amp; thermal impedance spikes on <strong>B-L3</strong> with spillover to <strong>A-L2</strong> &amp; <strong>C-L1</strong>.</div>
      </div>
      <div class="card compact">
        <div class="row-between"><span class="badge violet">FAULT #2 · FIRMWARE</span><span class="mono small muted">Since Dec 17</span></div>
        <h3 style="margin:10px 0 4px;font-size:15px">fw-2.4.1-rc</h3>
        <div class="small sec">Release-candidate firmware drives global <code>ble_pairing_ms</code> timeouts across all 3 factories &amp; all suppliers equally.</div>
      </div>
      <div class="card compact">
        <div class="row-between"><span class="badge teal">FAULT #3 · STATION DRIFT</span><span class="mono small muted">Since Dec 11</span></div>
        <h3 style="margin:10px 0 4px;font-size:15px">ST-C2-04 (Cork C-L2)</h3>
        <div class="small sec">Acoustic fixture drifts -7.2 dB SNR, creating false failures that immediately <strong>PASS on sibling retest</strong>.</div>
      </div>
    </div>

    <div class="grid grid-12">
      <div class="card span-7">
        <div class="card-head">
          <div>
            <h2 class="card-title">Differential Fault-Correlation Matrix</h2>
            <p class="card-sub">Switch dimension to isolate which factor cleanly separates failing vs. passing devices.</p>
          </div>
          <div class="sub-tabs" style="margin:0">
            <button class="sub-tab ${tab === 'batch' ? 'active' : ''}" data-ftab="batch">By Batch</button>
            <button class="sub-tab ${tab === 'firmware' ? 'active' : ''}" data-ftab="firmware">By Firmware</button>
            <button class="sub-tab ${tab === 'station' ? 'active' : ''}" data-ftab="station">By Station</button>
          </div>
        </div>
        ${matrixHtml}
      </div>

      <div class="card span-5">
        <div class="card-head">
          <div>
            <h2 class="card-title">Retest Recovery Flow</h2>
            <p class="card-sub">Failed → Retested on Sibling Station → Passed proves fixture drift vs. true hardware defect.</p>
          </div>
        </div>
        ${renderRetestSankeySVG(data.retest_recovery)}
        <div class="divider"></div>
        <div class="small sec">
          <strong>Key diagnostic insight:</strong> Units failing on <code>ST-C2-04</code> pass at &gt;90% when retested on <code>ST-C2-01/02/03</code>, whereas true VoltCore cell defects fail retest repeatedly.
        </div>
      </div>

      <div class="card span-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">Measured EXPLAIN QUERY PLAN Benchmark (${fmtNum(data.kpis.total_events)} Rows)</h2>
            <p class="card-sub">${esc(bench.query)}</p>
          </div>
          <span class="badge blue">${bench.speedup_x}× Faster (Median of 5 runs)</span>
        </div>
        <div class="grid grid-2">
          <div>
            <div class="row-between small" style="margin-bottom:5px">
              <span class="bold">Before · Unindexed Full Table Scan</span>
              <span class="mono bold" style="color:var(--red)">${bench.before_ms} ms</span>
            </div>
            <div class="bar-track" style="height:14px;margin-bottom:10px"><div class="bar-fill" style="width:${(100 * bench.before_ms / benchMax).toFixed(1)}%;background:#ff375f"></div></div>
            <pre class="code-block" style="font-size:11px">${esc((bench.plan_before || []).join('\n'))}</pre>
          </div>
          <div>
            <div class="row-between small" style="margin-bottom:5px">
              <span class="bold">After · Covering Composite Index</span>
              <span class="mono bold" style="color:var(--green)">${bench.after_ms} ms</span>
            </div>
            <div class="bar-track" style="height:14px;margin-bottom:10px"><div class="bar-fill" style="width:${Math.max(4, (100 * bench.after_ms / benchMax)).toFixed(1)}%;background:#30d158"></div></div>
            <pre class="code-block" style="font-size:11px">${esc((bench.plan_after || []).join('\n'))}</pre>
          </div>
        </div>
        ${bench.lesson ? `<div class="comm-box mt-12 small"><strong>Real engineering lesson measured during tuning:</strong> ${esc(bench.lesson)}</div>` : ''}
      </div>

      <div class="card span-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">12-Query SQL Analytics Workbench</h2>
            <p class="card-sub">Every query result below was computed directly from our deterministic SQLite database (mirroring <code>sql/003_analysis_queries.sql</code>).</p>
          </div>
          <button class="secondary-btn" id="sql-copy-csv">Copy Results CSV</button>
        </div>
        <div class="sub-tabs">
          ${sqlList.map((q) => `<button class="sub-tab ${q.id === activeSql.id ? 'active' : ''}" data-sql-id="${q.id}">${esc(q.id)} · ${esc(q.title.split('(')[0].trim().slice(0, 22))}</button>`).join('')}
        </div>
        <div class="mb-12">
          <div class="bold" style="font-size:14px">${esc(activeSql.id)}: ${esc(activeSql.title)}</div>
          <div class="small muted">${esc(activeSql.question)}</div>
        </div>
        <pre class="code-block mb-12">${esc(activeSql.sql)}</pre>
        <div class="table-wrap">
          <table>
            <thead><tr>${sqlCols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>
              ${sqlRows
                .map((r) => `<tr>${sqlCols.map((c) => `<td class="${typeof r[c] === 'number' ? 'num mono' : 'small'}">${esc(r[c])}</td>`).join('')}</tr>`)
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-ftab]').forEach((b) => {
    b.addEventListener('click', () => {
      state.selectedFaultTab = b.getAttribute('data-ftab');
      renderForensics(container, ctx);
    });
  });

  container.querySelectorAll('[data-sql-id]').forEach((b) => {
    b.addEventListener('click', () => {
      state.selectedSqlId = b.getAttribute('data-sql-id');
      renderForensics(container, ctx);
    });
  });

  container.querySelector('#sql-copy-csv')?.addEventListener('click', async () => {
    const csv = [sqlCols.join(','), ...sqlRows.map((r) => sqlCols.map((c) => JSON.stringify(r[c] ?? '')).join(','))].join('\n');
    try {
      await navigator.clipboard.writeText(csv);
      toast(`Copied ${activeSql.id} results (${sqlRows.length} rows) as CSV.`, 'success');
    } catch {
      toast('Clipboard blocked in this browser context.', 'error');
    }
  });

  container.querySelectorAll('[data-inspect]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const [kind, entity, testName] = cell.getAttribute('data-inspect').split('|');
      ctx.openCellInspector(kind, entity, testName);
    });
  });
}
