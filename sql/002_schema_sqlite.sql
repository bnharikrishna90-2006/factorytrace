-- FactoryTrace — SQLite 3 Schema (mirrors sql/001_schema_postgres.sql exactly)
PRAGMA foreign_keys = ON;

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
    received_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
    serial_no    TEXT PRIMARY KEY,
    line_id      TEXT NOT NULL REFERENCES lines(line_id),
    batch_id     TEXT NOT NULL REFERENCES batches(batch_id),
    built_at     TEXT NOT NULL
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
    measured_value   REAL NOT NULL CHECK (measured_value >= 0),
    firmware_version TEXT NOT NULL,
    operator_ref     TEXT,
    tested_at        TEXT NOT NULL,
    ingested_at      TEXT NOT NULL,
    is_retest        INTEGER NOT NULL DEFAULT 0 CHECK (is_retest IN (0, 1)),
    is_late          INTEGER NOT NULL DEFAULT 0 CHECK (is_late IN (0, 1))
);

CREATE TABLE IF NOT EXISTS tickets (
    ticket_id        TEXT PRIMARY KEY,
    line_id          TEXT NOT NULL REFERENCES lines(line_id),
    summary          TEXT NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('OPEN', 'INVESTIGATING', 'PENDING_APPROVAL', 'CLOSED', 'REJECTED')),
    root_cause       TEXT,
    rca_draft        TEXT,
    approval_status  TEXT CHECK (approval_status IN ('DRAFT', 'APPROVED', 'REJECTED') OR approval_status IS NULL),
    opened_at        TEXT NOT NULL,
    closed_at        TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
    audit_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    actor        TEXT NOT NULL,
    action       TEXT NOT NULL,
    target       TEXT NOT NULL,
    details      TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pipeline_events_meta (
    metric_key   TEXT PRIMARY KEY,
    metric_value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lines_factory ON lines(factory_id);
CREATE INDEX IF NOT EXISTS idx_devices_line_batch ON devices(line_id, batch_id);
