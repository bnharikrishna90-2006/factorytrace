// Pipeline & Chaos Lab — Animated Kafka KRaft -> Consumer -> HMAC -> SeaweedFS/Postgres -> DLQ

import { state, esc, fmtNum, appendAudit, toast } from '../state.js';

let simTimer = null;

export function stopPipelineTimer() {
  if (simTimer) {
    clearInterval(simTimer);
    simTimer = null;
  }
}

export function renderPipeline(container, ctx) {
  stopPipelineTimer();
  const p = state.pipeline;

  const paint = () => {
    const alive = p.consumerAlive;
    container.innerHTML = `
      <div class="hero-row">
        <div>
          <div class="eyebrow">WEEK 6 · STREAMING &amp; CHAOS ENGINEERING</div>
          <h1 class="page-title">Kafka KRaft Pipeline &amp; Crash-Recovery Lab.</h1>
          <p class="page-desc">
            Events keyed by <code>serial_no</code> flow through Kafka (KRaft, zero ZooKeeper), validate &amp; HMAC-hash <code>operator_id</code>, archive raw JSONL to SeaweedFS/S3, upsert idempotently on <code>event_id</code>, and commit offsets <strong>only after persistence</strong>.
          </p>
        </div>
        <div class="row">
          <span class="badge ${alive ? 'green' : 'red'}">${alive ? 'Consumer HEALTHY' : 'Consumer KILLED (Lag Building)'}</span>
          <span class="badge blue">Auto-Commit: OFF</span>
        </div>
      </div>

      <div class="card mb-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">Live Chaos Controls</h2>
            <p class="card-sub">Try killing the consumer, injecting duplicate retries or corrupt payloads, then restarting to verify zero data loss &amp; zero duplicates.</p>
          </div>
        </div>
        <div class="row">
          <button class="secondary-btn ${p.spikeActive ? 'active' : ''}" id="ch-spike">${p.spikeActive ? 'Stop VoltCore Spike' : 'Inject Failure Spike'}</button>
          <button class="secondary-btn" id="ch-dup">Send Duplicate Retries (+12)</button>
          <button class="secondary-btn" id="ch-bad">Send Malformed Frame → DLQ (+3)</button>
          ${alive
            ? `<button class="secondary-btn danger" id="ch-kill">Kill Consumer (Crash Test)</button>`
            : `<button class="secondary-btn success" id="ch-restart">Restart Consumer &amp; Replay Offsets</button>`}
          <button class="ghost-link" id="ch-pause">${p.running ? 'Pause Stream' : 'Resume Stream'}</button>
        </div>
      </div>

      <div class="grid grid-kpi mb-12">
        <div class="kpi-card">
          <div class="kpi-label">Kafka Messages Seen</div>
          <div class="kpi-value">${fmtNum(p.seen)}</div>
          <div class="kpi-foot">3 partitions · key=serial_no</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Unique Rows Persisted</div>
          <div class="kpi-value" style="color:var(--green)">${fmtNum(p.persisted)}</div>
          <div class="kpi-foot">PK dedup on <code>event_id</code></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Duplicates Blocked</div>
          <div class="kpi-value" style="color:var(--blue)">${fmtNum(p.duplicates)}</div>
          <div class="kpi-foot">ON CONFLICT DO NOTHING</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">DLQ Quarantined</div>
          <div class="kpi-value" style="color:var(--amber)">${fmtNum(p.dlq)}</div>
          <div class="kpi-foot"><code>factory.test-results.dlq</code></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Consumer Lag</div>
          <div class="kpi-value" style="color:${p.kafkaLag > 0 ? 'var(--red)' : 'var(--green)'}">${fmtNum(p.kafkaLag)}</div>
          <div class="kpi-foot">Uncommitted offsets queued</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Committed Offset</div>
          <div class="kpi-value">${fmtNum(p.lastCommittedOffset)}</div>
          <div class="kpi-foot">Manual commit post-write</div>
        </div>
      </div>

      <div class="card mb-12">
        <div class="card-head">
          <div>
            <h2 class="card-title">Animated Streaming Architecture</h2>
            <p class="card-sub">SeaweedFS chosen over archived MinIO CE · KRaft eliminates ZooKeeper dependency.</p>
          </div>
        </div>
        <svg viewBox="0 0 920 220" width="100%" style="display:block;max-height:230px">
          <!-- Connections -->
          <path d="M160 88 L230 88" stroke="#0071e3" stroke-width="2.2" stroke-dasharray="6 6" class="${p.running ? 'packet-flow' : ''}"/>
          <path d="M390 88 L460 88" stroke="${alive ? '#0071e3' : '#ff375f'}" stroke-width="2.2" stroke-dasharray="6 6" class="${p.running && alive ? 'packet-flow' : ''}"/>
          <path d="M620 72 L700 48" stroke="${alive ? '#30d158' : '#8b92a2'}" stroke-width="2" stroke-dasharray="5 5" class="${p.running && alive ? 'packet-flow' : ''}"/>
          <path d="M620 98 L700 120" stroke="${alive ? '#0071e3' : '#8b92a2'}" stroke-width="2.2" stroke-dasharray="5 5" class="${p.running && alive ? 'packet-flow' : ''}"/>
          <path d="M540 126 L540 162 L700 180" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5 5" class="${p.running && alive ? 'packet-flow' : ''}"/>

          <!-- Simulator -->
          <g class="pipe-node">
            <rect x="16" y="52" width="144" height="72" rx="14" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
            <text x="88" y="80" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--text)">ATE Simulator</text>
            <text x="88" y="98" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">Seed 20261227</text>
            <text x="88" y="113" text-anchor="middle" font-size="10" fill="${p.spikeActive ? '#ff375f' : '#30d158'}" font-weight="600">${p.spikeActive ? 'SPIKE INJECTED' : 'Normal Flow'}</text>
          </g>

          <!-- Kafka KRaft -->
          <g class="pipe-node">
            <rect x="230" y="42" width="160" height="92" rx="14" fill="var(--surface)" stroke="#0071e3" stroke-width="1.6"/>
            <text x="310" y="69" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--text)">Apache Kafka</text>
            <text x="310" y="85" text-anchor="middle" font-size="10.5" fill="var(--blue)">KRaft · No ZooKeeper</text>
            <rect x="248" y="98" width="38" height="18" rx="4" fill="var(--blue-soft)"/><text x="267" y="110.5" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--blue)">P0</text>
            <rect x="291" y="98" width="38" height="18" rx="4" fill="var(--blue-soft)"/><text x="310" y="110.5" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--blue)">P1</text>
            <rect x="334" y="98" width="38" height="18" rx="4" fill="var(--blue-soft)"/><text x="353" y="110.5" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--blue)">P2</text>
          </g>

          <!-- Consumer -->
          <g class="pipe-node ${alive ? '' : 'dead'}">
            <rect x="460" y="44" width="160" height="84" rx="14" fill="var(--surface)" stroke="${alive ? '#30d158' : '#ff375f'}" stroke-width="1.8"/>
            <text x="540" y="72" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--text)">Python Consumer</text>
            <text x="540" y="89" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">Validate + HMAC-SHA256</text>
            <text x="540" y="109" text-anchor="middle" font-size="10" font-weight="700" fill="${alive ? '#167c3c' : '#c9203d'}">${alive ? 'Manual Commit After Save' : 'OFFLINE — BUFFERED IN KAFKA'}</text>
          </g>

          <!-- SeaweedFS -->
          <g class="pipe-node">
            <rect x="700" y="18" width="202" height="58" rx="12" fill="var(--bg-subtle)" stroke="#30d158"/>
            <text x="801" y="43" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">SeaweedFS / AWS S3</text>
            <text x="801" y="59" text-anchor="middle" font-size="10" fill="var(--text-muted)">Raw JSONL · HMAC-only ops</text>
          </g>

          <!-- PostgreSQL -->
          <g class="pipe-node">
            <rect x="700" y="90" width="202" height="60" rx="12" fill="var(--bg-subtle)" stroke="#0071e3"/>
            <text x="801" y="116" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">PostgreSQL 16</text>
            <text x="801" y="132" text-anchor="middle" font-size="10" fill="var(--text-muted)">PK(event_id) · 0 dupes</text>
          </g>

          <!-- DLQ -->
          <g class="pipe-node">
            <rect x="700" y="162" width="202" height="46" rx="12" fill="var(--amber-soft)" stroke="#f59e0b"/>
            <text x="801" y="183" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--amber)">Dead-Letter Topic (DLQ)</text>
            <text x="801" y="197" text-anchor="middle" font-size="9.5" fill="var(--text-muted)">factory.test-results.dlq</text>
          </g>
        </svg>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Live Event Ingestion Stream</h2>
              <p class="card-sub">Every row carries an HMAC-SHA256 <code>operator_ref</code> — raw badge IDs never hit storage.</p>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Event ID</th><th>Line · Station</th><th>Test</th><th>Status</th><th>HMAC Op</th></tr>
              </thead>
              <tbody>
                ${(p.recentLog.length ? p.recentLog : state.data.stream_sample.slice(0, 8))
                  .slice(0, 8)
                  .map((e) => `<tr>
                    <td class="mono small">${esc(e.event_id)}</td>
                    <td class="small">${esc(e.line_id || 'B-L3')} · <code>${esc(e.station_id)}</code></td>
                    <td class="small">${esc(e.test_name)}</td>
                    <td><span class="badge ${e._tag === 'DUP' ? 'blue' : e._tag === 'DLQ' ? 'amber' : e.result === 'FAIL' ? 'red' : 'green'}">${esc(e._tag || e.result)}</span></td>
                    <td class="mono small muted">${esc((e.operator_ref || '—').slice(0, 12))}…</td>
                  </tr>`)
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Dead-Letter Topic Inspector</h2>
              <p class="card-sub">Malformed events quarantined without crashing the consumer loop.</p>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Offset</th><th>Reason Code</th><th>Sample Payload</th></tr>
              </thead>
              <tbody>
                ${p.dlqFeed
                  .slice(0, 7)
                  .map((d) => `<tr>
                    <td class="mono num small">${fmtNum(d.offset)}</td>
                    <td><span class="badge amber">${esc(d.reason)}</span></td>
                    <td class="mono small muted" style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(typeof d.payload === 'string' ? d.payload : JSON.stringify(d.payload))}</td>
                  </tr>`)
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Bind buttons
    container.querySelector('#ch-spike')?.addEventListener('click', () => {
      p.spikeActive = !p.spikeActive;
      toast(p.spikeActive ? 'Injecting elevated VoltCore battery FAIL events into stream.' : 'Stopped failure-spike injection.', p.spikeActive ? 'info' : 'success');
      paint();
    });
    container.querySelector('#ch-dup')?.addEventListener('click', () => {
      const batch = state.data.stream_sample.slice(0, 12);
      p.seen += batch.length;
      if (p.consumerAlive) {
        p.duplicates += batch.length;
        p.lastCommittedOffset = p.seen;
        p.recentLog.unshift({ ...batch[0], _tag: 'DUP' });
        toast(`Replayed 12 duplicate event_ids → 12 blocked by PK, 0 duplicate rows created!`, 'success');
      } else {
        p.pendingBuffer.push(...batch.map((b) => ({ ...b, _kind: 'DUP' })));
        p.kafkaLag = p.pendingBuffer.length;
        toast('Queued 12 duplicates in Kafka partition (consumer offline).', 'info');
      }
      paint();
    });
    container.querySelector('#ch-bad')?.addEventListener('click', () => {
      const bad = [
        { offset: p.seen + 1, reason: 'NEGATIVE_MEASURED_VALUE', payload: { event_id: `EVT-X-${p.dlq + 1}`, measured_value: -88.2 } },
        { offset: p.seen + 2, reason: 'MISSING_SERIAL_NO', payload: { event_id: `EVT-X-${p.dlq + 2}`, result: 'PASS' } },
        { offset: p.seen + 3, reason: 'CORRUPT_JSON_FRAME', payload: '{event_id: bad_frame' },
      ];
      p.seen += 3;
      if (p.consumerAlive) {
        p.dlq += 3;
        p.dlqFeed.unshift(...bad);
        p.lastCommittedOffset = p.seen;
        p.recentLog.unshift({ event_id: `EVT-X-${p.dlq}`, line_id: 'B-L3', station_id: 'DLQ', test_name: 'schema_reject', result: 'FAIL', operator_ref: 'quarantined', _tag: 'DLQ' });
        toast('3 malformed frames routed to factory.test-results.dlq safely.', 'info');
      } else {
        p.pendingBuffer.push(...bad.map((b) => ({ ...b, _kind: 'DLQ' })));
        p.kafkaLag = p.pendingBuffer.length;
        toast('3 malformed frames buffered in Kafka (consumer offline).', 'info');
      }
      paint();
    });
    container.querySelector('#ch-kill')?.addEventListener('click', () => {
      p.consumerAlive = false;
      appendAudit('chaos-lab', 'KILL_CONSUMER', 'factorytrace-consumer-v1', 'Simulated mid-stream crash; Kafka retaining uncommitted offsets.');
      toast('Consumer KILLED. Producer keeps writing — watch Kafka lag climb!', 'error');
      paint();
    });
    container.querySelector('#ch-restart')?.addEventListener('click', () => {
      const queued = p.pendingBuffer.splice(0, p.pendingBuffer.length);
      let ins = 0, dup = 0, dlq = 0;
      for (const item of queued) {
        if (item._kind === 'DUP') dup++;
        else if (item._kind === 'DLQ') { dlq++; p.dlqFeed.unshift(item); }
        else ins++;
      }
      p.persisted += ins;
      p.duplicates += dup;
      p.dlq += dlq;
      p.kafkaLag = 0;
      p.consumerAlive = true;
      p.lastCommittedOffset = p.seen;
      appendAudit('chaos-lab', 'RESTART_CONSUMER', 'factorytrace-consumer-v1', `Replayed ${queued.length} queued msgs: +${ins} inserted, ${dup} dupes blocked, ${dlq} DLQ.`);
      toast(`Consumer restarted! Replayed ${queued.length} msgs → +${ins} saved, ${dup} dupes blocked, ${dlq} DLQ, 0 lost.`, 'success');
      paint();
    });
    container.querySelector('#ch-pause')?.addEventListener('click', () => {
      p.running = !p.running;
      paint();
    });
  };

  paint();

  // Gentle live telemetry tick (only updates when user is actively on Pipeline tab)
  simTimer = setInterval(() => {
    if (state.view !== 'pipeline' || !p.running) return;
    const sample = state.data.stream_sample;
    const picked = sample[Math.floor(Math.random() * sample.length)];
    const evt = {
      ...picked,
      event_id: `LIVE-${String(p.seen + 1).slice(-6)}`,
      line_id: p.spikeActive ? 'B-L3' : picked.line_id,
      test_name: p.spikeActive ? 'battery_discharge_mah' : picked.test_name,
      result: p.spikeActive ? (Math.random() < 0.45 ? 'FAIL' : 'PASS') : picked.result,
    };
    p.seen += 1;
    if (p.consumerAlive) {
      p.persisted += 1;
      p.lastCommittedOffset = p.seen;
      p.recentLog.unshift(evt);
      if (p.recentLog.length > 10) p.recentLog.length = 10;
    } else {
      p.pendingBuffer.push(evt);
      p.kafkaLag = p.pendingBuffer.length;
    }
    paint();
  }, 1900);
}
