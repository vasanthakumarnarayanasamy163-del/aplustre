"""Integration tests for FastAPI endpoints."""

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_analyze_sample_set_b_and_download_report() -> None:
    resp = client.post("/api/analyze/sample/set_b_mismatch?demo_cache=true")
    assert resp.status_code == 200
    data = resp.json()
    assert data["demo_cache_used"] is True
    assert data["engine_result"]["emissions_tco2"] == 2154.79
    assert data["engine_result"]["in_scope_tco2"] == 1100.96
    assert data["engine_result"]["ets_cost_eur"] == 77067.01
    assert data["engine_result"]["anomalies"][0]["type"] == "quantity_mismatch"
    assert data["engine_result"]["anomalies"][0]["severity"] == "critical"
    assert data["explanation"]["numbers_verified"] is True

    job_id = data["job_id"]
    md_resp = client.get(f"/api/report/{job_id}?format=md")
    assert md_resp.status_code == 200
    assert "SAMPLE DATA" in md_resp.text


def test_analyze_sample_set_a_no_false_alarm() -> None:
    resp = client.post("/api/analyze/sample/set_a_clean?demo_cache=true")
    assert resp.status_code == 200
    assert resp.json()["engine_result"]["anomalies"] == []


def test_upload_rejects_invalid_extension() -> None:
    resp = client.post(
        "/api/analyze/upload",
        files={"files": ("malware.exe", b"mz", "application/octet-stream")},
    )
    assert resp.status_code == 400


def test_all_sample_sets_and_chat_smoke() -> None:
    for sample_id in ("set_a_clean", "set_b_mismatch", "set_c_messy", "set_d_injection", "set_e_subtle"):
        resp = client.post(f"/api/analyze/sample/{sample_id}?demo_cache=true")
        assert resp.status_code == 200
        payload = resp.json()
        assert payload["sample_set"] == sample_id
        assert payload["engine_result"]["emissions_tco2"] >= 0
        assert isinstance(payload["explanation"]["numbers_verified"], bool)
        assert len(payload["explanation"]["summary"]) > 0

        if sample_id == "set_b_mismatch":
            chat_resp = client.post(
                "/api/chat",
                json={"question": "What is the EU ETS cost?", "job_id": payload["job_id"], "history": []},
            )
            assert chat_resp.status_code == 200
            assert len(chat_resp.json()["answer"]) > 0


def test_auth_session_roundtrip() -> None:
    me_unauth = client.get("/api/auth/me")
    assert me_unauth.status_code == 401

    login = client.post(
        "/api/auth/session",
        json={"email": "ops@aplustre.test", "name": "Ops Lead", "provider": "google"},
    )
    assert login.status_code == 200
    assert login.json()["authenticated"] is True

    me_auth = client.get("/api/auth/me")
    assert me_auth.status_code == 200
    assert me_auth.json()["email"] == "ops@aplustre.test"

    logout = client.post("/api/auth/logout")
    assert logout.status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_health_selftest() -> None:
    """Verify deterministic engine selftest endpoint returns exact expected numbers."""
    resp = client.get("/api/health/selftest")
    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "emissions_tco2": 2154.79,
        "in_scope_tco2": 1100.96,
        "ets_cost_eur": 77067.01,
    }


def test_sample_sets_c_and_e_verified_numbers_and_provenance() -> None:
    """Verify Sets C & E pass numbers_verified and return input_hashes + calculated_at."""
    for set_name in ("set_c_messy", "set_e_subtle"):
        resp = client.post(f"/api/analyze/sample/{set_name}?demo_cache=true")
        assert resp.status_code == 200
        body = resp.json()
        assert body["explanation"]["numbers_verified"] is True
        assert body["calculated_at"]
        hashes = body["input_hashes"]
        assert isinstance(hashes, dict) and len(hashes) >= 1
        for digest in hashes.values():
            assert len(digest) == 64
            assert all(ch in "0123456789abcdef" for ch in digest)


def test_semicolon_csv_upload_and_eua_year_scaling() -> None:
    """Verify semicolon-delimited CSV uploads parse cleanly and scale with EUA/year."""
    csv_payload = (
        b"date;leg;fuel_grade;me_mt;ae_mt;boiler_mt;total_mt;rob_mt\n"
        b"2026-03-01;at_berth_eu;VLSFO;0.0;4.0;1.0;5.0;495.0\n"
        b"2026-03-02;extra_eu_in;VLSFO;30.0;4.0;0.0;34.0;461.0\n"
    )

    resp_2026 = client.post(
        "/api/analyze/upload",
        files=[("files", ("fuel_log.csv", csv_payload, "text/csv"))],
        data={"demo_cache": "false", "year": "2026", "eua_price_eur": "70.0"},
    )
    assert resp_2026.status_code == 200
    body_2026 = resp_2026.json()
    assert "fuel_log.csv" in body_2026["input_hashes"]
    assert len(body_2026["input_hashes"]["fuel_log.csv"]) == 64
    cost_2026 = body_2026["engine_result"]["ets_cost_eur"]
    assert cost_2026 > 0

    resp_2025 = client.post(
        "/api/analyze/upload",
        files=[("files", ("fuel_log.csv", csv_payload, "text/csv"))],
        data={"demo_cache": "false", "year": "2025", "eua_price_eur": "140.0"},
    )
    assert resp_2025.status_code == 200
    cost_2025 = resp_2025.json()["engine_result"]["ets_cost_eur"]
    assert abs(cost_2025 - (cost_2026 * 0.7 * 2.0)) <= 0.05


def test_european_number_parsing() -> None:
    """Verify _parse_float handles European thousands/decimal and standard floats."""
    from extraction import _parse_float

    assert _parse_float("1.234,56") == 1234.56
    assert _parse_float("-2.500,75") == -2500.75
    assert _parse_float("420,5") == 420.5
    assert _parse_float("1,234.56") == 1234.56


def test_duplicate_bdn_emits_warning() -> None:
    """Verify duplicate BDN numbers emit a warning anomaly in reconciliation."""
    from engine.reconcile import reconcile_receipts
    from models import BunkerDelivery, ExtractedField, SourceRef

    src = SourceRef(
        source_document="bdn.pdf",
        source_location="page 1",
        raw_text_snippet="BDN-999 VLSFO 250.0 MT",
    )
    bdn = BunkerDelivery(
        bdn_no=ExtractedField(value="BDN-999", unit=None, confidence=0.99, source=src),
        fuel_grade=ExtractedField(value="VLSFO", unit=None, confidence=0.99, source=src),
        quantity_mt=ExtractedField(value=250.0, unit="MT", confidence=0.99, source=src),
        delivery_date=ExtractedField(
            value="2026-03-01", unit=None, confidence=0.99, source=src
        ),
        port=ExtractedField(value="Rotterdam", unit=None, confidence=0.99, source=src),
    )
    anomalies = reconcile_receipts([bdn, bdn.model_copy()], [])
    dup_anomalies = [a for a in anomalies if a.id == "dup-bdn-1"]
    assert len(dup_anomalies) == 1
    assert dup_anomalies[0].severity == "warning"
    assert dup_anomalies[0].type == "quantity_mismatch"
    assert "Duplicate BDN number detected" in dup_anomalies[0].message


def test_corrupt_empty_pdf_upload_returns_400() -> None:
    """Verify empty/corrupt file uploads fail loudly with HTTP 400."""
    resp = client.post(
        "/api/analyze/upload",
        files=[("files", ("empty.pdf", b"", "application/pdf"))],
        data={"demo_cache": "false"},
    )
    assert resp.status_code == 400
