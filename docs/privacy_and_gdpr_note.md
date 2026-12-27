# Privacy, Data Inventory & Retention Note

> **Important disclaimer:** This note documents how FactoryTrace practices **GDPR-inspired privacy-by-design engineering principles** (data minimization, pseudonymization, storage limitation, least privilege, and accountability) on **100% synthetic data**. It does **not** constitute legal advice, GDPR certification, or regulatory compliance attestation.

## 1. Data Inventory

| Data Element | Table / Store | Classification | Purpose | Retention | Safeguard |
|---|---|---|---|---|---|
| `operator_id` (raw badge ID) | In-memory at ingestion **only** | Internal / Personal-like (synthetic) | Attribute test events without exposing raw identity | **0 days (never stored)** | Replaced with `HMAC-SHA256(secret, operator_id)` before DB & S3 write |
| `operator_ref` (pseudonym) | `test_results` + SeaweedFS raw JSONL | Pseudonymized identifier | Short-term shift/station correlation during incident triage | **90 days** | Automated purge sets `operator_ref = NULL` and records count in `audit_log` |
| `serial_no`, `batch_id`, `firmware_version` | `devices`, `test_results`, `batches` | Non-personal manufacturing metadata | Quality traceability, recall scoping, RCA | 365 days | PK/FK integrity, read-only MCP role |
| `tickets.summary` | `tickets` | Free-text untrusted input | Incident tracking & RCA workflow | 365 days | Delimited & sanitized before AI agent prompt ingestion |
| `audit_log` | `audit_log` | Append-only governance log | Trace every MCP call, RCA approval/rejection, and purge event | 365 days | No delete permission granted to application roles |

## 2. Keyed Hashing (HMAC-SHA256)

A plain SHA-256 hash of predictable badge IDs (e.g., `OP-001`..`OP-050`) is trivially reversible via rainbow tables. FactoryTrace uses **keyed `HMAC-SHA256`** with an environment-injected secret (`OPERATOR_HMAC_SECRET`, never committed to Git) producing a truncated 24-hex pseudonym `op_<hex24>`. Raw badge IDs are stripped **prior to serialization** into SeaweedFS/S3 raw JSONL batches and PostgreSQL.

## 3. Role-Based Access Control (RBAC)

| Capability | `viewer` | `support_analyst` | `factory_engineer` | `admin` | `mcp_readonly` (DB role) |
|---|:---:|:---:|:---:|:---:|:---:|
| Read dashboards, SQL insights & Excel exports | ✅ | ✅ | ✅ | ✅ | ✅ |
| Invoke read-only MCP query tools | — | ✅ | ✅ | ✅ | ✅ |
| Save RCA **drafts** (never final close) | — | ✅ | ✅ | ✅ | Draft-only via API |
| Approve / Reject RCA & close tickets | — | — | ✅ | ✅ | ❌ |
| Run 90-day operator retention purge | — | — | — | ✅ | ❌ |

## 4. Known Limitations

- Secret key rotation requires dual-key lookup windows if cross-rotation correlation is needed.
- Raw S3/SeaweedFS archives past 90 days rely on bucket lifecycle policies alongside the DB SQL purge script.
