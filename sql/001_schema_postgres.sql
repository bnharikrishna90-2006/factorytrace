-- FactoryTrace — PostgreSQL 16 Schema, Constraints, Indexes & RBAC Roles
-- All data is synthetic. Implements the 7-table roadmap model plus station_id.

CREATE TABLE IF NOT EXISTS factories (
    factory_id   TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    country      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lines (
    line_id      TEXT PRIMARY KEY,
    factory_id   TEXT NOT NULL REFERENCES factories(factory_id)
);

CREATE TABLE IF NOT EXISTS batches (
    batch_id           TEXT PRIMARY KEY,
    component_supplier TEXT NOT NULL,
    received_at        TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
    serial_no    TEXT PRIMARY KEY,
    line_id      TEXT NOT NULL REFERENCES lines(line_id),
    batch_id     TEXT NOT NULL REFERENCES batches(batch_id),
    built_at     TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS test_results (
    event_id         TEXT PRIMARY KEY,
    serial_no        TEXT NOT NULL REFERENCES devices(serial_no),
    station_id       TEXT NOT NULL,
    test_name        TEXT NOT NULL CHECK (test_name IN (
                         'battery_discharge_mah',
                         'thermal_impedance_c',
                         'ble_pairing_ms',
                         'audio_mic_snr_db',
                         'display_luminance_nits'
                     )),
    result           TEXT NOT NULL CHECK (result IN ('PASS', 'FAIL')),
    measured_value   DOUBLE PRECISION NOT NULL CHECK (measured_value >= 0),
    firmware_version TEXT NOT NULL,
    operator_ref     TEXT, -- HMAC-SHA256 pseudonym; NULL after 90-day retention purge
    tested_at        TIMESTAMPTZ NOT NULL,
    ingested_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_retest        BOOLEAN NOT NULL DEFAULT FALSE,
    is_late          BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS tickets (
    ticket_id        TEXT PRIMARY KEY,
    line_id          TEXT NOT NULL REFERENCES lines(line_id),
    summary          TEXT NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('OPEN', 'INVESTIGATING', 'PENDING_APPROVAL', 'CLOSED', 'REJECTED')),
    root_cause       TEXT,
    rca_draft        TEXT,
    approval_status  TEXT CHECK (approval_status IN ('DRAFT', 'APPROVED', 'REJECTED') OR approval_status IS NULL),
    opened_at        TIMESTAMPTZ NOT NULL,
    closed_at        TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_log (
    audit_id     BIGSERIAL PRIMARY KEY,
    actor        TEXT NOT NULL,
    action       TEXT NOT NULL,
    target       TEXT NOT NULL,
    details      TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Baseline foreign-key indexes
CREATE INDEX IF NOT EXISTS idx_lines_factory ON lines(factory_id);
CREATE INDEX IF NOT EXISTS idx_devices_line_batch ON devices(line_id, batch_id);

-- Performance indexes (benchmarked in sql/004_optimization_benchmark.sql)
CREATE INDEX IF NOT EXISTS idx_tr_tested_at_result ON test_results(tested_at, result);
CREATE INDEX IF NOT EXISTS idx_tr_serial_tested ON test_results(serial_no, tested_at);
CREATE INDEX IF NOT EXISTS idx_tr_test_fw_result ON test_results(test_name, firmware_version, result);
CREATE INDEX IF NOT EXISTS idx_tr_station_test_result ON test_results(station_id, test_name, result);
CREATE INDEX IF NOT EXISTS idx_tr_failures_partial ON test_results(test_name, station_id, tested_at)
    WHERE result = 'FAIL';
CREATE INDEX IF NOT EXISTS idx_tr_operator_retention ON test_results(tested_at)
    WHERE operator_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_status_line ON tickets(status, line_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_log(created_at DESC);

-- Least-privilege RBAC roles (MCP read-only user)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_readonly') THEN
        CREATE ROLE mcp_readonly LOGIN PASSWORD 'ft_ro_change_me';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ft_analyst') THEN
        CREATE ROLE ft_analyst NOLOGIN;
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO mcp_readonly, ft_analyst;
GRANT SELECT ON factories, lines, batches, devices, test_results, tickets TO mcp_readonly;
GRANT INSERT ON audit_log TO mcp_readonly;
GRANT USAGE, SELECT ON SEQUENCE audit_log_audit_id_seq TO mcp_readonly;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON factories, lines, batches, devices, test_results, tickets FROM mcp_readonly;
