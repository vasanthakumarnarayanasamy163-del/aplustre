"""Firebase Firestore job persistence with automatic in-memory fallback."""

from __future__ import annotations

import logging
import os
from collections import OrderedDict
from datetime import UTC, datetime
from typing import Any

logger = logging.getLogger(__name__)
MAX_MEMORY_JOBS = 100
COLLECTION_NAME = "compliance_jobs"


class JobStore:
    """Stores and retrieves compliance audit jobs via Firestore or bounded memory."""

    def __init__(self, firestore_client: Any | None = None) -> None:
        self._memory: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._db: Any | None = firestore_client
        self._initialized = firestore_client is not None

    def _ensure_firestore(self) -> Any | None:
        if self._initialized:
            return self._db
        self._initialized = True

        project_id = os.getenv("FIREBASE_PROJECT_ID") or os.getenv("GOOGLE_CLOUD_PROJECT")
        creds_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        emulator = os.getenv("FIRESTORE_EMULATOR_HOST")
        cloud_firestore = os.getenv("K_SERVICE") and os.getenv("FIRESTORE_ENABLED", "").lower() == "true"
        if not ((creds_path and os.path.exists(creds_path)) or emulator or cloud_firestore):
            return None

        try:
            import firebase_admin  # type: ignore[import-untyped]
            from firebase_admin import credentials, firestore  # type: ignore[import-untyped]

            if not firebase_admin._apps:
                if creds_path and os.path.exists(creds_path):
                    cred = credentials.Certificate(creds_path)
                    firebase_admin.initialize_app(cred, {"projectId": project_id} if project_id else None)
                else:
                    firebase_admin.initialize_app(options={"projectId": project_id} if project_id else None)
            self._db = firestore.client()
            logger.info("Firebase Firestore backend initialized.")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Firestore unavailable, using in-memory store: %s", exc)
            self._db = None
        return self._db

    def is_firestore_active(self) -> bool:
        return self._ensure_firestore() is not None

    def save_job(self, job_id: str, payload: dict[str, Any]) -> None:
        record = {
            **payload,
            "created_at": payload.get("created_at") or datetime.now(UTC).isoformat(),
        }
        self._memory[job_id] = record
        while len(self._memory) > MAX_MEMORY_JOBS:
            self._memory.popitem(last=False)

        db = self._ensure_firestore()
        if db is not None:
            try:
                db.collection(COLLECTION_NAME).document(job_id).set(record)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Failed to write job %s to Firestore: %s", job_id, exc)

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        if job_id in self._memory:
            return self._memory[job_id]

        db = self._ensure_firestore()
        if db is not None:
            try:
                doc = db.collection(COLLECTION_NAME).document(job_id).get()
                if doc.exists:
                    data = doc.to_dict()
                    if isinstance(data, dict):
                        self._memory[job_id] = data
                        return data
            except Exception as exc:  # noqa: BLE001
                logger.warning("Failed to read job %s from Firestore: %s", job_id, exc)
        return None

    def list_recent_jobs(self, limit: int = 10) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        db = self._ensure_firestore()
        if db is not None:
            try:
                docs = (
                    db.collection(COLLECTION_NAME)
                    .order_by("created_at", direction="DESCENDING")
                    .limit(limit)
                    .stream()
                )
                for d in docs:
                    data = d.to_dict()
                    if isinstance(data, dict):
                        items.append(data)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Failed to list jobs from Firestore: %s", exc)

        if not items:
            items = list(reversed(list(self._memory.values())))[:limit]

        return [
            {
                "job_id": j.get("job_id"),
                "sample_set": j.get("sample_set"),
                "created_at": j.get("created_at"),
                "emissions_tco2": j.get("engine_result", {}).get("emissions_tco2"),
                "ets_cost_eur": j.get("engine_result", {}).get("ets_cost_eur"),
                "anomaly_count": len(j.get("engine_result", {}).get("anomalies", [])),
            }
            for j in items
        ]
