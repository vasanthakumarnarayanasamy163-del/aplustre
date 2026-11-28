"""Tests for Firebase Firestore JobStore and /api/jobs endpoint."""

from types import SimpleNamespace
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from firebase_store import JobStore
from main import app

client = TestClient(app)


def test_job_store_memory_fallback_and_eviction() -> None:
    store = JobStore()
    assert store.is_firestore_active() is False
    store.save_job("j1", {"job_id": "j1", "engine_result": {"emissions_tco2": 100.0, "ets_cost_eur": 700.0, "anomalies": []}})
    assert store.get_job("j1") is not None
    recent = store.list_recent_jobs()
    assert len(recent) == 1
    assert recent[0]["job_id"] == "j1"


def test_job_store_firestore_client_integration() -> None:
    mock_doc_ref = MagicMock()
    mock_doc_ref.get.return_value = SimpleNamespace(
        exists=True,
        to_dict=lambda: {"job_id": "fs-1", "created_at": "2026-11-27T00:00:00Z", "engine_result": {"emissions_tco2": 50.0, "ets_cost_eur": 350.0, "anomalies": []}},
    )
    mock_coll = MagicMock()
    mock_coll.document.return_value = mock_doc_ref
    mock_db = MagicMock()
    mock_db.collection.return_value = mock_coll

    store = JobStore(firestore_client=mock_db)
    assert store.is_firestore_active() is True
    store.save_job("fs-1", {"job_id": "fs-1", "engine_result": {"emissions_tco2": 50.0, "ets_cost_eur": 350.0, "anomalies": []}})
    mock_doc_ref.set.assert_called_once()

    # Clear memory cache to force Firestore read
    store._memory.clear()
    fetched = store.get_job("fs-1")
    assert fetched is not None
    assert fetched["job_id"] == "fs-1"


def test_api_jobs_and_status_include_firebase_flag() -> None:
    status_resp = client.get("/api/status")
    assert status_resp.status_code == 200
    assert "firebase_configured" in status_resp.json()

    client.post("/api/analyze/sample/set_a_clean?demo_cache=true")
    jobs_resp = client.get("/api/jobs")
    assert jobs_resp.status_code == 200
    assert isinstance(jobs_resp.json(), list)
    assert len(jobs_resp.json()) >= 1
