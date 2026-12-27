# Stakeholder Communications — Factory B · Line 3 Battery Spike

Two tailored versions of the exact same incident: one executive summary for a non-technical Factory Operations Manager, and one technical brief for a Test / Reliability Engineer.

---

## A. To: Factory Operations Manager (Non-Technical)

**Subject:** Action Required: Factory B Line 3 Battery Test Failures Isolated to Supplier Batch

Hi team,

Starting December 14, battery tests on **Line 3 at Factory B** began failing at roughly four times the normal rate, reducing line output and increasing rework.

**What we found:** The issue is **not** our equipment or software. It traces back to a single incoming component batch (**VoltCore Electronics, `BATCH-VLT-2026-042`**). Units built with alternate battery batches on the exact same line continue to pass at normal rates.

**Immediate actions recommended:**
1. Pause use of `BATCH-VLT-2026-042` and switch Line 3 to our alternate supplier stock today.
2. Place affected finished units built since Dec 14 on temporary quality hold pending re-screening.
3. Open a Supplier Corrective Action Request (SCAR) with VoltCore Electronics with our test evidence attached.

**Status:** Containment plan is drafted in ticket `TKT-1001` and ready for your sign-off. Expected line yield recovery within 1 shift after lot changeover.

Best,  
FactoryTrace Support Ops

---

## B. To: Manufacturing Test & Reliability Engineer (Technical)

**Subject:** [RCA] `TKT-1001` — `battery_discharge_mah` & `thermal_impedance_c` Spike Isolated to `BATCH-VLT-2026-042`

Hi Engineering,

Root-cause differential analysis on `TKT-1001` ruled out firmware regressions and ATE drift:

- **Primary Signal:** `battery_discharge_mah` failure rate elevated specifically for devices linked to `batches.batch_id = 'BATCH-VLT-2026-042'` (`component_supplier = 'VoltCore Electronics'`, received `2026-12-12`).
- **Spillover Confirmation:** Devices from `BATCH-VLT-2026-042` routed to **Factory A · Line 2** show the same failure signature, proving batch correlation independent of factory/line fixtures.
- **Station Control:** All four stations on `B-L3` (`ST-B3-01` through `ST-B3-04`) exhibit comparable failure rates on `BATCH-VLT-2026-042` and baseline pass rates on non-VoltCore batches.
- **Firmware Control:** Both `fw-2.3.8` and `fw-2.4.0` fail when paired with `BATCH-VLT-2026-042` (separate issue: `fw-2.4.1-rc` drives `ble_pairing_ms` regressions globally — tracked under `TKT-1002`).
- **Data Integrity Check:** Pipeline DLQ rate steady; duplicate retry rows deduplicated on `event_id` prior to aggregation.

**Next technical actions:** Pull 10 randomly sampled failed serials (`get_device_history`) for destructive cell-impedance bench verification and confirm `mcp_readonly` query counts match the Excel pivot export. Exact SQL and row counts attached in `docs/rca_report_line3.md`.
