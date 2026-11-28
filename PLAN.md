# Aplustre — Implementation Plan (`PLAN.md`)

## Mission & Principle
Build **Aplustre**, a Gemini-powered carbon-compliance agent for Indian mid-size fleets calling at EU ports (Chennai to Rotterdam) for the **Gemini 4 Sprints** hackathon.
> **Core Principle:** Gemini reads, reasons and explains. Code calculates and detects. Humans approve.

## Verified Stack & Model IDs (via Developer Knowledge MCP & `gemini-api` skill)
- **Default Gemini Model:** `gemini-4-hydrogen` (multimodal PDF/image/text, structured output, function calling, 1M context). Note: `gemini-2.5-*` is deprecated.
- **SDK:** `google-genai` (`from google import genai; from google.genai import types`).
- **Structured Output:** `types.GenerateContentConfig(response_mime_type="application/json", response_schema=PydanticModel, temperature=0.0)`.
- **Function Calling:** Python callables passed in `tools=[...]`; manual/logged execution or automatic with trace capture, plus deterministic 20s timeout fallback.
- **Backend:** Python 3.13 + FastAPI + Pydantic v2 (`backend/`). Pure Python calculation engine (`backend/engine/`).
- **Frontend:** React + TypeScript + Vite + Tailwind v4 + shadcn/ui + TanStack Table + Recharts (`frontend/`).
- **Deploy:** Multi-stage `Dockerfile` -> Cloud Run (`gcloud run deploy --source .`), Cloud Storage for uploads/reports, in-memory job state.

## Build Phases
1. **Phase 1 — Skeleton Deploy:** Verify `/api/health`, React shell, Dockerfile, and Cloud Run / GCS readiness.
2. **Phase 2 — Models & Fixtures:** Pydantic v2 schemas (`SourceRef`, `ExtractedField[T]`, `BunkerDelivery`, `NoonEntry`, `Anomaly`, `EngineResult`) validated against `backend/tests/fixtures/set_*`.
3. **Phase 3 — Gemini Extraction:** Multimodal extraction (`bdn.pdf`, `noon_report.pdf`, `bdn_scan.jpg`), pandas CSV parsing with Gemini column mapping, code-based unit normalization (kg -> MT), prompt-injection defense, retry-once on schema failure.
4. **Phase 4 — Deterministic Engine:** Pure Python `factors.py`, `reconcile.py`, `rob_check.py`, `emissions.py`, `ets.py`, `fueleu.py` (90%+ test coverage, hand-computed test assertions, zero network/AI imports).
5. **Phase 5 — Agent, Explain & Trust Panel:** Gemini function-calling orchestrator with 20s deterministic fallback + agent trace; `explain.py` grounded strictly in `EngineResult` with code-enforced number-check + templated fallback.
6. **Phase 6 — Guided Stepper UI:** Single projector-friendly stepper (Load -> Reading -> Review -> Finding -> Cost -> Explanation -> Trust Panel -> Draft Report) + Demo cache toggle + SAMPLE DATA watermark.
7. **Phase 7–9 — Harden, Deploy, Rehearse & Submit:** Upload limits (10 MB, pdf/png/jpg/csv), locked CORS, secret scan, Cloud Run deploy, `README.md`, `DEMO.md`.
