# SOP-001: Responding to a Manufacturing Failure-Spike Alert

**Version:** 1.0 · **Owner:** Factory Quality & Test Engineering · **Scope:** All simulated factories (A, B, C)

> Someone unfamiliar with FactoryTrace should be able to execute this procedure end-to-end without asking clarifying questions.

## 1. Trigger Conditions

| Severity | Condition | Initial SLA | Escalate To |
|---|---|---|---|
| **SEV-1 (Critical)** | Line failure rate ≥ 15% over rolling 24h OR ≥ 3× 7-day baseline on safety/battery tests | 15 min | Factory Ops Manager + Supplier Quality Lead |
| **SEV-2 (Warning)** | Line failure rate ≥ 8% over rolling 24h OR single station diverges ≥ 3× from peer stations | 1 hour | Line Test Engineer + Shift Supervisor |
| **SEV-3 (Data Quality)** | DLQ reject rate > 2% OR duplicate retry ratio > 5% in 1 hour | 4 hours | Pipeline / Platform On-Call |

## 2. Step-by-Step Response

1. **Confirm it is NOT a data-pipeline artifact (2 minutes)**
   - Open *Pipeline & Chaos Lab* (or Grafana *Data Quality* panel).
   - Check **DLQ Rejected**, **Duplicate Rate**, and **Late/Out-of-Order Events**.
   - If DLQ spikes sharply while healthy stations drop out, classify as **SEV-3** and notify Platform On-Call before halting hardware.

2. **Scope the blast radius (3 minutes)**
   - Filter dashboard by **Factory**, **Line**, and **Date Window** (last 7 days vs. prior 7 days).
   - Record: affected `test_name`, baseline failure rate, spike failure rate, first spike timestamp, and impacted device count.

3. **Run the Three-Factor Differential Check (5 minutes)**
   - **Supplier Batch Test:** Check `compare_batches(test_name)`. If one `batch_id` fails sharply across multiple lines/stations while other batches on the same line stay nominal → **Bad Supplier Batch**.
   - **Firmware Test:** Check failure rate grouped by `firmware_version`. If failures cluster on one release across multiple factories/suppliers → **Faulty Firmware Rollout**.
   - **Station Calibration Test:** Check failure rate by `station_id` AND **retest recovery rate**. If failures occur on a single station and retests on sibling stations pass > 80% → **Miscalibrated Test Station**.

4. **Generate and Human-Review the RCA Draft (5 minutes)**
   - Open the ticket in *AI RCA Copilot* and run investigation.
   - Verify the agent cites concrete `event_id` / `batch_id` / `station_id` / `firmware_version` evidence and passed prompt-injection checks.
   - **Never auto-close a ticket or halt a line without human sign-off.** Click **Approve** (or **Reject** with notes) as `factory_engineer` or `admin`.

5. **Execute Containment**
   - *Bad Supplier Batch:* Quarantine lot, place supplier quality hold, swap line feed to alternate batch, screen shipped units built since lot receipt.
   - *Faulty Firmware:* Pause progressive rollout, roll affected lines back to last known-good version (`fw-2.3.8`), re-flash quarantined units.
   - *Miscalibrated Station:* Disable station in ATE router, run golden-reference calibration fixture, retest queued devices on sibling stations.

6. **Communicate & Close**
   - Send **Executive Summary** to Factory Operations Manager (business impact, containment, ETA).
   - Send **Technical Brief** to Test Engineering (exact SQL evidence, station/batch/firmware IDs, verification criteria).
   - Confirm ticket closes with verified `root_cause` and audit log entry.
