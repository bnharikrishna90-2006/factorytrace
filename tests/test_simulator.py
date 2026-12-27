"""Tests for deterministic simulator and hidden fault injection."""

from simulator.generator import generate_dataset


def test_deterministic_seed_reproducibility():
    a = generate_dataset(target_events=2500, seed=42, include_archived_retention_rows=5)
    b = generate_dataset(target_events=2500, seed=42, include_archived_retention_rows=5)
    assert len(a["test_results"]) == len(b["test_results"])
    assert a["test_results"][0] == b["test_results"][0]
    assert a["test_results"][-1] == b["test_results"][-1]
    assert a["stream_meta"]["late_events_flagged"] == b["stream_meta"]["late_events_flagged"]


def test_no_raw_operator_ids_emitted():
    ds = generate_dataset(target_events=2000, seed=123, include_archived_retention_rows=5)
    for row in ds["test_results"]:
        op_ref = row[7]
        assert op_ref is not None
        assert op_ref.startswith("op_")
        assert not op_ref.startswith("OP-")


def test_hidden_faults_present():
    ds = generate_dataset(target_events=15000, seed=20261227, include_archived_retention_rows=0)
    dev_batch = {d[0]: d[2] for d in ds["devices"]}
    # Fault #1: VoltCore battery discharge fails significantly higher than healthy Novacell
    vlt = [r for r in ds["test_results"] if r[3] == "battery_discharge_mah" and dev_batch[r[1]] == "BATCH-VLT-2026-042"]
    nxp = [r for r in ds["test_results"] if r[3] == "battery_discharge_mah" and dev_batch[r[1]] == "BATCH-NXP-2026-038"]
    vlt_rate = sum(1 for r in vlt if r[4] == "FAIL") / len(vlt)
    nxp_rate = sum(1 for r in nxp if r[4] == "FAIL") / len(nxp)
    assert vlt_rate > nxp_rate * 4.0

    # Fault #2: fw-2.4.1-rc BLE pairing fails higher than fw-2.3.8
    fw_bad = [r for r in ds["test_results"] if r[3] == "ble_pairing_ms" and r[6] == "fw-2.4.1-rc"]
    fw_ok = [r for r in ds["test_results"] if r[3] == "ble_pairing_ms" and r[6] == "fw-2.3.8"]
    assert (sum(1 for r in fw_bad if r[4] == "FAIL") / len(fw_bad)) > (sum(1 for r in fw_ok if r[4] == "FAIL") / len(fw_ok)) * 4.0

    # Fault #3: ST-C2-04 audio mic SNR fails higher than ST-C2-01
    st_bad = [r for r in ds["test_results"] if r[3] == "audio_mic_snr_db" and r[2] == "ST-C2-04"]
    st_ok = [r for r in ds["test_results"] if r[3] == "audio_mic_snr_db" and r[2] == "ST-C2-01"]
    assert (sum(1 for r in st_bad if r[4] == "FAIL") / len(st_bad)) > (sum(1 for r in st_ok if r[4] == "FAIL") / len(st_ok)) * 4.0
