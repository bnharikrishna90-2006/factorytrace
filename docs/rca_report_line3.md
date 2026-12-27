# RCA Report — Factory B · Line 3 Battery Test Failure Spike (`TKT-1001`)

**Date:** December 2026 · **Author:** B N Harikrishna · **Dataset:** Synthetic Seed `20261227` (`1,000,129` events, `198,609` devices)

---

## 1. Executive Impact Summary

Beginning **2026-12-14**, `battery_discharge_mah` and `thermal_impedance_c` failures surged sharply on **Factory B · Line 3 (`B-L3`)**. Using FactoryTrace's differential SQL forensics and MCP-backed AI RCA agent, the primary failure spike was isolated to a **single incoming component batch**: **`BATCH-VLT-2026-042`** from **VoltCore Electronics** (received `2026-12-12`).

Two **separate** concurrent faults were also discovered and intentionally NOT conflated with the VoltCore battery defect:
- **Fault #2 (`FAULTY_FIRMWARE`):** `fw-2.4.1-rc` rolled out globally starting `2026-12-17`, elevating `ble_pairing_ms` failures across all 3 factories & all suppliers.
- **Fault #3 (`MISCALIBRATED_STATION`):** Test station `ST-C2-04` on **Cork Factory C · Line 2** drifted starting `2026-12-11`, producing **23.97%** `audio_mic_snr_db` failures (vs. ~1.5% on sibling stations `ST-C2-01..03`) with **95.8%–96.6%** retest recovery when routed to sibling stations.

---

## 2. Timeline

| Date (UTC) | Event |
|---|---|
| `2026-11-30` | Synthetic baseline monitoring window begins across Austin (`FAC-A`), Bengaluru (`FAC-B`), Cork (`FAC-C`) |
| `2026-12-11` | `ST-C2-04` acoustic/optical fixture begins drifting (Fault #3) |
| `2026-12-12` | `BATCH-VLT-2026-042` (VoltCore) and healthy backup `BATCH-NXP-2026-043` (Novacell) received |
| `2026-12-14` | `BATCH-VLT-2026-042` enters builds on `B-L3`, `A-L2`, and `C-L1`; battery & thermal failures spike (Fault #1) |
| `2026-12-16` | Incident ticket `TKT-1001` opened for `B-L3` battery failures |
| `2026-12-17` | `fw-2.4.1-rc` canary rolls out globally across all lines (Fault #2) |

---

## 3. Evidence & Differential Proof

1. **Batch Isolation (`compare_batches('battery_discharge_mah')`):** `BATCH-VLT-2026-042` fails dramatically higher than all 5 peer batches, including healthy backup `BATCH-NXP-2026-043` built on the **exact same line (`B-L3`)**.
2. **Cross-Factory Spillover:** Units using `BATCH-VLT-2026-042` on `A-L2` (Austin) and `C-L1` (Cork) display the same failure signature, ruling out single-line mechanical fixture defects.
3. **Station Control:** All four stations on `B-L3` (`ST-B3-01`..`ST-B3-04`) fail comparably on `BATCH-VLT-2026-042` and pass normally on alternate batches.
4. **Data Pipeline Integrity:** Duplicate `event_id` rows in DB = **0** (`15,002` retries deduplicated); malformed payloads quarantined to `factory.test-results.dlq` (`4,001`).

---

## 4. Containment, Fix & Prevention

- **Immediate Containment:** Quarantine `BATCH-VLT-2026-042`, switch `B-L3` / `A-L2` / `C-L1` feeds to `BATCH-NXP-2026-043`, place shipped builds from Dec 14+ on temporary quality hold.
- **Root Fix:** Issue Supplier Corrective Action Request (SCAR) to VoltCore Electronics for high internal-resistance cell screening.
- **Prevention:** Automated incoming-lot statistical acceptance sampling, Grafana SEV-2 rolling 24h alert (`> 8%`), and weekly Excel pivot review.

---

## 5. Measured SQL & Agent Evaluation Metrics

- **Selective Partial Covering Index (`idx_tr_failures_partial` on `ST-C2-04` failures):** `63.91 ms → 0.25 ms` (**255.64× speedup**, median of 5 runs on `1,000,129` rows). Note: a broad 7-day 250k-row join only improved `1.07×` (`95.1 ms → 88.59 ms`), confirming indexes deliver maximal gains on selective failure slices.
- **AI RCA Evaluation (16 scenarios):** `16 / 16 (100.0%)` after v1→v2 iteration (v1 scored `10 / 16` because overlapping `fw-2.4.1-rc` was genuinely active in Dec 17+ windows of VoltCore/station tickets — kept honest by adding explicit dual-fault compound tests `EVAL-08` and `EVAL-10`!). False-positive rate: **`0.0%` (`0/4`)**. Prompt injections neutralized: **`2 / 2`**.
