-- FactoryTrace — Week 3 Analytical SQL Suite (12 Business Questions)
-- Works on PostgreSQL 16 (and portable ANSI SQL variants executed in SQLite tests).

-- Q1: Failure rate by factory and line
SELECT
    f.factory_id,
    f.name AS factory_name,
    d.line_id,
    COUNT(*) AS total_tests,
    SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) AS failed_tests,
    ROUND(100.0 * SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct
FROM test_results t
JOIN devices d ON d.serial_no = t.serial_no
JOIN lines l ON l.line_id = d.line_id
JOIN factories f ON f.factory_id = l.factory_id
GROUP BY f.factory_id, f.name, d.line_id
ORDER BY failure_rate_pct DESC;

-- Q2: Failure rate by component batch & supplier (isolates Hidden Fault #1: BATCH-VLT-2026-042)
SELECT
    b.batch_id,
    b.component_supplier,
    t.test_name,
    COUNT(*) AS total_tests,
    SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) AS failed_tests,
    ROUND(100.0 * SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct
FROM test_results t
JOIN devices d ON d.serial_no = t.serial_no
JOIN batches b ON b.batch_id = d.batch_id
WHERE t.test_name IN ('battery_discharge_mah', 'thermal_impedance_c')
GROUP BY b.batch_id, b.component_supplier, t.test_name
ORDER BY failure_rate_pct DESC;

-- Q3: First-Pass Yield (FPY) — share of devices passing ALL tests on their first attempt
WITH first_attempts AS (
    SELECT
        serial_no,
        test_name,
        result,
        ROW_NUMBER() OVER (PARTITION BY serial_no, test_name ORDER BY tested_at ASC, event_id ASC) AS rn
    FROM test_results
    WHERE is_retest = 0
),
device_outcome AS (
    SELECT
        serial_no,
        MAX(CASE WHEN result = 'FAIL' THEN 1 ELSE 0 END) AS had_fail
    FROM first_attempts
    WHERE rn = 1
    GROUP BY serial_no
)
SELECT
    COUNT(*) AS total_devices,
    SUM(CASE WHEN had_fail = 0 THEN 1 ELSE 0 END) AS first_pass_devices,
    ROUND(100.0 * SUM(CASE WHEN had_fail = 0 THEN 1 ELSE 0 END) / COUNT(*), 2) AS fpy_pct
FROM device_outcome;

-- Q4: Week-on-week failure-rate delta using LAG() window function
WITH weekly AS (
    SELECT
        d.line_id,
        SUBSTR(t.tested_at, 1, 10) AS test_day,
        COUNT(*) AS tests,
        SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) AS fails
    FROM test_results t
    JOIN devices d ON d.serial_no = t.serial_no
    GROUP BY d.line_id, test_day
),
wow AS (
    SELECT
        line_id,
        test_day,
        ROUND(100.0 * fails / tests, 2) AS fail_pct,
        LAG(ROUND(100.0 * fails / tests, 2), 7) OVER (PARTITION BY line_id ORDER BY test_day) AS prior_week_fail_pct
    FROM weekly
)
SELECT
    line_id,
    test_day,
    fail_pct,
    prior_week_fail_pct,
    ROUND(fail_pct - prior_week_fail_pct, 2) AS wow_delta_pp
FROM wow
WHERE prior_week_fail_pct IS NOT NULL
ORDER BY wow_delta_pp DESC
LIMIT 20;

-- Q5: Failure rate by firmware version (isolates Hidden Fault #2: fw-2.4.1-rc)
SELECT
    t.firmware_version,
    t.test_name,
    COUNT(*) AS total_tests,
    SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) AS failed_tests,
    ROUND(100.0 * SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct
FROM test_results t
WHERE t.test_name = 'ble_pairing_ms'
GROUP BY t.firmware_version, t.test_name
ORDER BY failure_rate_pct DESC;

-- Q6: Failure rate by station vs sibling stations (isolates Hidden Fault #3: ST-C2-04)
SELECT
    d.line_id,
    t.station_id,
    t.test_name,
    COUNT(*) AS total_tests,
    SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) AS failed_tests,
    ROUND(100.0 * SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct
FROM test_results t
JOIN devices d ON d.serial_no = t.serial_no
WHERE d.line_id = 'C-L2' AND t.test_name = 'audio_mic_snr_db'
GROUP BY d.line_id, t.station_id, t.test_name
ORDER BY failure_rate_pct DESC;

-- Q7: Devices that failed, were retested, and passed (strong station-drift signal)
SELECT
    f.station_id AS failed_station,
    r.station_id AS retest_station,
    f.test_name,
    COUNT(*) AS retested_devices,
    SUM(CASE WHEN r.result = 'PASS' THEN 1 ELSE 0 END) AS recovered_pass,
    ROUND(100.0 * SUM(CASE WHEN r.result = 'PASS' THEN 1 ELSE 0 END) / COUNT(*), 2) AS recovery_rate_pct
FROM test_results f
JOIN test_results r
  ON r.serial_no = f.serial_no
 AND r.test_name = f.test_name
 AND r.is_retest = 1
WHERE f.result = 'FAIL' AND f.is_retest = 0
GROUP BY f.station_id, r.station_id, f.test_name
HAVING COUNT(*) >= 20
ORDER BY recovery_rate_pct DESC, retested_devices DESC
LIMIT 15;

-- Q8: Cross-factory spillover check for suspect batch (rules out single-line fixture bias)
SELECT
    l.factory_id,
    d.line_id,
    d.batch_id,
    COUNT(*) AS tests,
    ROUND(100.0 * SUM(CASE WHEN t.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS fail_pct
FROM test_results t
JOIN devices d ON d.serial_no = t.serial_no
JOIN lines l ON l.line_id = d.line_id
WHERE d.batch_id IN ('BATCH-VLT-2026-042', 'BATCH-NXP-2026-043')
  AND t.test_name = 'battery_discharge_mah'
GROUP BY l.factory_id, d.line_id, d.batch_id
ORDER BY d.batch_id DESC, fail_pct DESC;

-- Q9: Top failing tests globally
SELECT
    test_name,
    COUNT(*) AS total_tests,
    SUM(CASE WHEN result = 'FAIL' THEN 1 ELSE 0 END) AS failed_tests,
    ROUND(100.0 * SUM(CASE WHEN result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS fail_pct,
    ROUND(AVG(measured_value), 2) AS avg_value
FROM test_results
GROUP BY test_name
ORDER BY fail_pct DESC;

-- Q10: Late / out-of-order ingestion records
SELECT
    SUBSTR(tested_at, 1, 10) AS test_day,
    COUNT(*) AS total_events,
    SUM(is_late) AS late_events,
    ROUND(100.0 * SUM(is_late) / COUNT(*), 2) AS late_pct
FROM test_results
GROUP BY test_day
ORDER BY late_events DESC
LIMIT 10;

-- Q11: Duplicate event_id check (must always be 0 after idempotent ingestion)
SELECT
    event_id,
    COUNT(*) AS occurrences
FROM test_results
GROUP BY event_id
HAVING COUNT(*) > 1;

-- Q12: Active open/pending tickets by line with failure context
SELECT
    tk.ticket_id,
    tk.line_id,
    tk.status,
    tk.approval_status,
    tk.opened_at,
    tk.summary
FROM tickets tk
WHERE tk.status IN ('OPEN', 'INVESTIGATING', 'PENDING_APPROVAL')
ORDER BY tk.opened_at DESC;
