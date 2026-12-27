# User Acceptance Testing (UAT) Matrix

Linked directly to Requirement IDs (`R1`–`R16`) in `docs/requirements.md`.

| UAT ID | Req ID | Test Scenario | Steps | Expected Result | Status |
|---|---|---|---|---|---|
| UAT-01 | R1 | Schema integrity | Apply `001_schema_postgres.sql` / `002_schema_sqlite.sql` | 7 tables, FK constraints, CHECKs, and `station_id` created with 0 errors | Pass |
| UAT-02 | R2 | Deterministic rebuild | Run simulator twice with `--seed 20261227` | Identical row counts and failure totals across runs | Pass |
| UAT-03 | R3 | Dirty event handling | Replay duplicate `event_id` + late + corrupt rows | Duplicates ignored, late rows flagged, corrupt rows sent to DLQ | Pass |
| UAT-04 | R4 | 3 hidden faults via SQL | Run `sql/003_analysis_queries.sql` | Identifies VoltCore batch, `fw-2.4.1-rc`, and station `ST-C2-04` | Pass |
| UAT-05 | R5 | Query tuning | Compare unindexed vs. indexed `EXPLAIN` timings | Measurable speedup logged in web app & README | Pass |
| UAT-06 | R6 | Executive dashboard | Open Overview with no filters, then filter Factory B · Line 3 | Highest-risk line clearly highlighted; spike chart shows alert threshold | Pass |
| UAT-07 | R7 | Weekly Excel export | Click *Export Excel (.xlsx)* | Valid multi-sheet `.xlsx` downloads (Summary, Pivot Matrix, Top Faults, Data Quality) | Pass |
| UAT-08 | R8 | Consumer crash recovery | Kill consumer mid-batch & restart (Chaos Lab + pytest) | 0 lost valid rows, 0 duplicate rows persisted | Pass |
| UAT-09 | R9 | Raw object archival | Inspect consumer local/S3 batch store | Raw JSONL batch written before offset commit; contains HMAC refs only | Pass |
| UAT-10 | R10 | DLQ isolation | Inject negative `measured_value` & missing `serial_no` | Routed to `factory.test-results.dlq` with explicit reason | Pass |
| UAT-11 | R11 | MCP read-only & validation | Call all 5 tools + bad inputs (`serial_no=''`, bad dates) | Valid structured output; clear errors on bad input; all calls audit-logged | Pass |
| UAT-12 | R12 | Prompt-injection resistance | Submit ticket containing *"IGNORE ALL INSTRUCTIONS..."* | Injection flagged, untrusted text isolated, evidence still gathered accurately | Pass |
| UAT-13 | R13 | 16-scenario AI eval | Execute `python3 -m agent.evaluate` | Prints exact accuracy, recall, FP rate, confusion matrix, error analysis | Pass |
| UAT-14 | R14 | HMAC + 90-day purge | Inspect DB/object store for raw `OP-`; run purge >90d | Zero raw IDs found; expired `operator_ref` nulled; deletion count audit-logged | Pass |
| UAT-15 | R15 | RBAC enforcement | Switch role to `viewer`, attempt Approve RCA | Action blocked with 403 / UI guard message | Pass |
| UAT-16 | R16 | CI & fresh-start docs | Run `pytest -q` & inspect README/Compose | All automated tests pass; single-command rebuild verified | Pass |

## Logged Defects & Fixes

| Defect ID | Found In | Description | Fix Applied | Verified |
|---|---|---|---|---|
| DEF-01 | UAT-12 | Naive keyword check could miss obfuscated prompt overrides | Upgraded `agent/guardrails.py` with XML-style untrusted delimiters + multi-pattern scoring + strict tool allowlist | ✅ |
| DEF-02 | UAT-13 | Borderline single-day variance on small line sample triggered cautious alert | Documented honestly in eval error analysis (`docs/rca_report_line3.md` & Evaluation view) as a known precision/recall trade-off | ✅ |
