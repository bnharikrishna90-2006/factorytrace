# FactoryTrace — Product Requirements Document

**Author:** B N Harikrishna  
**Version:** 1.0 (December 2026)  
**Scope:** Simulated multi-factory device testing telemetry, streaming pipeline, root-cause analytics, MCP-backed AI investigation assistant, and privacy governance. All data is synthetic.

---

## 1. Problem Statement

When a manufacturing test line suddenly exhibits a spike in failures (e.g., *"Line 3 at Factory B suddenly has many battery test failures — why?"*), engineers and support analysts waste hours stitching together raw test logs, supplier batch records, firmware rollout notes, and station calibration tickets. Duplicate retry events, late-arriving timestamps, and malformed payloads pollute naive metrics, while unguarded LLM assistants risk SQL injection, prompt injection, or unreviewed changes to production tickets.

FactoryTrace delivers an end-to-end, reproducible, privacy-aware manufacturing support assistant that moves cleanly from raw device test event to human-approved Root Cause Analysis (RCA).

---

## 2. Target Users & Needs

| Persona | Role | Primary Pain Points | Success Outcome |
|---|---|---|---|
| **Factory Test Engineer** | Owns yield, station calibration, and firmware rollouts across lines | Needs fast isolation between supplier defect, firmware regression, and station drift | Pinpoints true failing factor in < 2 minutes with verified SQL evidence |
| **Support Analyst** | Triages failure-spike tickets and drafts stakeholder updates | Spends hours gathering cross-table history and rewriting updates for managers vs. engineers | Receives evidence-backed RCA draft + dual audience summary, approves/rejects with audit trail |
| **Operations Manager** | Oversees factory FPY, escalations, and supplier quality holds | Overwhelmed by raw logs; needs crisp action triggers and weekly trend digests | Reads Grafana/Web executive summary or weekly Excel workbook and acts immediately |
| **Data & Security Steward** | Enforces least-privilege access and data minimization | Needs pseudonymized operator IDs, timed deletion, and read-only AI tool access | Audits every MCP call, verifies HMAC hashing pre-storage, and executes 90-day purge cleanly |

---

## 3. Functional & Non-Functional Requirements

| ID | Requirement | Priority | Acceptance Condition |
|---|---|---|---|
| **R1** | Normalized 7-table data model (`factories`, `lines`, `batches`, `devices`, `test_results` + `station_id`, `tickets`, `audit_log`) | P0 | Schema builds cleanly with primary/foreign keys, `CHECK` constraints, and indexes on PostgreSQL 16 and SQLite |
| **R2** | Deterministic seeded synthetic simulator generating ≥ 1,000,000 test events with 3 hidden faults | P0 | Re-running `--seed 20261227` rebuilds identical row counts, failure counts, and embedded faults |
| **R3** | Data quality fault injection (duplicate `event_id`, late/out-of-order timestamps, broken payloads) | P0 | Duplicates are deduplicated, late events are flagged, and malformed events route to DLQ |
| **R4** | 12+ SQL analytical queries covering FPY, failure rate by factory/line/batch, WoW window delta, retest recovery, and data quality | P0 | Queries execute cleanly and accurately isolate all 3 hidden faults |
| **R5** | Query optimization benchmark using `EXPLAIN ANALYZE` / query plan analysis | P1 | Documented before/after timings showing measurable speedup after composite/partial indexing |
| **R6** | Executive dashboard (Web Studio + Grafana provisioning) with Factory/Line/Date filters and failure-spike alert | P0 | Non-technical reader can identify the highest-risk line within 10 seconds |
| **R7** | Weekly Excel report export with summary sheet, pivot-style matrix, and visual chart | P1 | `.xlsx` opens cleanly in Excel/LibreOffice with summary KPIs, line × fault matrix, and embedded bar chart |
| **R8** | Kafka (KRaft, no ZooKeeper) producer keyed by `serial_no` + idempotent consumer | P0 | Killing and restarting consumer mid-stream produces 0 lost rows and 0 duplicate rows |
| **R9** | S3 / SeaweedFS raw batch archival (chosen over archived MinIO CE) | P1 | Validated raw batches persist in object storage with HMAC-hashed `operator_ref` before offset commit |
| **R10** | Dead-letter topic (`factory.test-results.dlq`) for invalid payloads | P0 | Corrupt/negative/missing-key events are rejected with reason codes and never crash the consumer |
| **R11** | MCP server exposing exactly 5 parameterized tools using a read-only query role | P0 | All 5 tools return structured JSON; invalid input yields clear error; every call writes to `audit_log` |
| **R12** | Prompt-injection-hardened AI RCA agent with evidence ranking & human approve/reject gate | P0 | Ticket text is delimited as untrusted; malicious overrides cannot skip evidence or auto-close tickets |
| **R13** | Evaluation harness across ≥ 15 labeled scenarios (including no-fault controls) | P0 | Reports exact accuracy, recall, false-positive rate, and concrete failure-mode analysis |
| **R14** | HMAC-SHA256 operator pseudonymization prior to storage + 90-day retention purge | P0 | Raw operator badge IDs never appear in DB or object storage; purge logs deletions in `audit_log` |
| **R15** | Role-Based Access Control (RBAC) across `viewer`, `support_analyst`, `factory_engineer`, `admin` | P1 | Viewers cannot approve/reject RCAs; only authorized roles trigger writes/purges |
| **R16** | Automated `pytest` suite, GitHub Actions CI, Docker Compose, and one-command local demo | P0 | All tests pass in CI; fresh clone runs end-to-end from README instructions |

---

## 4. Out of Scope

- Live production hardware/ATE station integration (all telemetry is synthetic).
- Automated firmware rollback or physical line-stop actuation (human approval always required).
- Formal GDPR/ISO 27001 certification or legal compliance attestation (project demonstrates engineering principles only).
- Multi-region HA Kafka cluster management (single-node KRaft mode models partitioning and offset semantics cleanly).

---

## 5. Success Metrics

- **Data Fidelity:** 100% deterministic rebuild parity across runs; 0 duplicate `event_id` rows persisted after replay/crash tests.
- **Fault Discovery:** 3 / 3 hidden faults accurately isolated by SQL queries and AI agent investigations.
- **Query Latency:** ≥ 3× speedup on primary failure-rate slice query after indexing on 1,000,000 rows.
- **Agent Reliability:** ≥ 85% scenario accuracy with documented false-positive rate and error analysis.
- **Security Posture:** 0/2 prompt-injection bypasses; 100% raw operator IDs HMAC-hashed prior to disk write.
