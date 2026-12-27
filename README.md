# FactoryTrace — Manufacturing Quality Intelligence & AI RCA Studio

**Live Web Studio:** https://bnharikrishna90-2006.github.io/factorytrace/  
> **Built by B N Harikrishna · December 2026**  
> An end-to-end, reproducible manufacturing reliability platform: **1,000,129 synthetic device test events** streamed through **Apache Kafka (KRaft)** → **HMAC-SHA256 Consumer** → **SeaweedFS/S3 + PostgreSQL 16** → **Grafana & Excel (.xlsx)** → **Read-Only MCP Python SDK Server** → **Prompt-Injection-Hardened AI RCA Agent** — wrapped in an Apple-grade interactive web studio.

---

## Example Problem Solved
> *“Line 3 at Factory B suddenly has many battery test failures. Why?”*

FactoryTrace isolates **three distinct hidden faults** injected deterministically into seed `20261227`:
1. **Bad Supplier Batch (`FAULT-01`):** `BATCH-VLT-2026-042` (*VoltCore Electronics*) drives battery discharge & thermal impedance spikes on `B-L3` with spillover to `A-L2` & `C-L1`.
2. **Faulty Firmware (`FAULT-02`):** `fw-2.4.1-rc` drives global `ble_pairing_ms` timeouts across all 3 factories & all suppliers starting Dec 17.
3. **Miscalibrated Test Station (`FAULT-03`):** `ST-C2-04` (*Cork Factory C · Line 2*) produces **23.97%** `audio_mic_snr_db` failures vs. ~1.5% on sibling stations, with **95.8%–96.6%** retest recovery when moved to `ST-C2-01/02/03`.

---

## Architecture

```text
Simulator (Seed 20261227 · 1,000,129 events · 198,609 devices)
   │  key = serial_no
   ▼
Apache Kafka (KRaft mode — zero ZooKeeper)
   │  validate + HMAC-SHA256(operator_id) + manual offset commit AFTER persist
   ▼
Python Consumer ──► malformed (4,001) ──► DLQ (factory.test-results.dlq)
   ├──► SeaweedFS / AWS S3 (raw JSONL, HMAC-only; chosen over archived MinIO CE)
   └──► PostgreSQL 16 / SQLite (PK = event_id, 0 duplicates persisted)
           ├──► Web Studio (zero build step, 4-sheet OOXML .xlsx export) + Grafana
           └──► MCP Python SDK Server (5 parameterized tools, mcp_readonly role, audit_log)
                   └──► AI RCA Agent (untrusted ticket isolation, prompt-injection defense)
                           └──► Human-in-the-Loop RBAC Approval Gate
```

---

## Measured Results (Reproducible via `make rebuild && make eval`)

| Metric | Measured Value | Notes |
|---|---:|---|
| Unique events persisted | **1,000,129** | `198,609` devices across 3 factories, 10 lines, 40 stations |
| Kafka messages modeled | **1,019,132** | `15,002` duplicates blocked · `20,109` late flagged · `4,001` DLQ quarantined |
| First-Pass Yield (FPY) | **90.28%** | `179,306 / 198,609` devices passed all 5 tests on first attempt |
| Retest recovery (`ST-C2-04` → sibling) | **95.79% – 96.63%** | Strong signature distinguishing fixture drift from hardware defects |
| SQL optimization (`EXPLAIN QUERY PLAN`) | **63.91 ms → 0.25 ms (255.64×)** | Partial covering index `idx_tr_failures_partial` (`WHERE result='FAIL'`) |
| AI RCA 16-scenario eval | **16 / 16 (100.0%)** | `0.0%` false-positive rate (`0/4` controls) · v1 scored `10/16` (see iteration note) |
| Adversarial prompt injections blocked | **2 / 2** | XML untrusted delimiters + strict read-only/draft-only MCP allowlist |
| Raw operator IDs stored | **0** | Keyed `HMAC-SHA256` before disk/S3 write + 90-day purge (`80` archive rows) |
| Automated tests (`pytest`) | **12 / 12 passed** | Determinism, HMAC, retention, crash replay, MCP safety, agent eval |

---

## Interactive Web Studio (`web/`)

Six refined, responsive views with **Light Precision Studio / Dark Control Room** theme switching, `⌘K` Command Palette, interactive Factory Floor Topology cross-filtering, live Kafka Crash-Recovery Chaos Lab, **zero-dependency 4-sheet `.xlsx` Excel export**, RBAC switcher (`Viewer`, `Support Analyst`, `Factory Engineer`, `Admin`), and **live WebCrypto HMAC-SHA256 pseudonymizer**:

1. **Overview** — KPIs, clickable 3-factory floor map, failure-spike time series w/ SEV-2 alert line, incident queue
2. **Pipeline & Chaos Lab** — Animated KRaft stream, Kill/Restart consumer crash test proving 0 lost / 0 dupes, DLQ inspector
3. **Root Cause Lab** — Batch/Firmware/Station heatmaps, Retest Recovery Sankey flow, `EXPLAIN` benchmark, 12-query SQL Workbench
4. **AI Copilot & MCP** — 5-tool MCP trace, live prompt-injection playground, dual stakeholder notes (Manager vs Engineer), Approve/Reject gate
5. **Eval Harness** — 16-scenario matrix, confusion matrix, honest v1→v2 engineering iteration story
6. **Privacy & Docs** — Live HMAC-SHA256 lab, 90-day purge simulator, RBAC table, append-only audit log, R1–R16 UAT tracker, Resume Card

---

## Quick Start

### 1. Instant Local Live Demo (Zero Docker Needed)
```bash
git clone <your-repo-url> && cd factorytrace
python3 -m pip install -r requirements-dev.txt
make rebuild   # ~9s to build 1,000,129 rows + run SQL benchmark
make eval      # run 16-scenario AI agent eval
make test      # pytest -v
make demo      # http://127.0.0.1:8787 (real SQLite API + web UI)
```

### 2. Full Stack (Kafka KRaft + PostgreSQL 16 + SeaweedFS + Grafana + FastAPI)
```bash
cp .env.example .env
make docker-up
```

### 3. Deploy Public Resume Website (GitHub Pages / Vercel / Netlify)
Deploy the `web/` directory directly — **zero build step required** (`web/vercel.json` & `web/_redirects` included). See [docs/deployment_guide.md](docs/deployment_guide.md).

---

## Resume Bullets (Strictly Measured)

- Built **FactoryTrace**, a manufacturing support pipeline (Kafka KRaft, SeaweedFS, PostgreSQL, FastAPI, Docker Compose) processing **1,019,132** synthetic events (**1,000,129** unique persisted, **15,002** duplicates blocked, **4,001** DLQ quarantined, zero data loss on simulated crash replay).
- Wrote **12 analytical SQL queries** isolating **3/3 injected hidden faults** (bad supplier batch, faulty firmware, miscalibrated station) and accelerated a selective failure-spike query from **63.91 ms to 0.25 ms (255.64×)** via a partial covering index.
- Built a read-only **MCP Python SDK server** (5 parameterized tools, audit logging) and prompt-injection-hardened **AI RCA agent** achieving **16/16 (100.0%)** accuracy, **0.0%** false-positive rate, and **2/2** injections blocked behind human RBAC approval.

---

## Project Docs

- [Requirements (R1–R16)](docs/requirements.md) · [Process Flow](docs/process_flow.md) · [RCA Report](docs/rca_report_line3.md)
- [Escalation SOP](docs/sop_failure_spike.md) · [Manager vs. Engineer Comms](docs/stakeholder_comms.md)
- [Privacy & GDPR-Principles Note](docs/privacy_and_gdpr_note.md) · [UAT Matrix](docs/uat_test_cases.md) · [Deployment Guide](docs/deployment_guide.md)

## Known Limitations

- All data is **synthetic** (deterministic seed); hardware ATE integration and automated line-stop actuation are intentionally out of scope.
- Privacy features practice GDPR-inspired engineering principles (HMAC pseudonymization, 90-day retention purge, RBAC); the project is **not** GDPR-certified or legally audited.
- `agent/rca_agent.py` uses transparent statistical lift rules over live MCP SQL outputs (no opaque external LLM API key required so reviewers can run the entire benchmark deterministically offline).
