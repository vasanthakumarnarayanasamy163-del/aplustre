"""FastAPI application for Aplustre maritime carbon-compliance agent."""

from __future__ import annotations

import asyncio
import hashlib
import os
import secrets
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from dotenv import load_dotenv
from fastapi import Cookie, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from pydantic import BaseModel, Field

from agent import run_compliance_agent
from chat import ChatRequest, ChatResponse, answer_compliance_question, is_gemini_configured
from demo_fixtures import FIXTURES_DIR, load_recorded_sample
from engine.factors import DEFAULT_EUA_PRICE_EUR, DEFAULT_REPORTING_YEAR
from explain import generate_explanation
from extraction import extract_bdn_with_gemini, extract_noon_pdf_with_gemini, parse_fuel_log_csv
from firebase_store import JobStore
from models import (
    AgentTraceStep,
    Anomaly,
    BunkerDelivery,
    EngineResult,
    ExplanationResult,
    ExtractionResult,
    NoonEntry,
)
from report import render_html_report, render_markdown_report

load_dotenv()

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB per file
MAX_UPLOAD_FILES = 10
MAX_JOBS_STORED = 100
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".csv"}
ALLOWED_SAMPLE_SETS = {
    "set_a_clean",
    "set_b_mismatch",
    "set_c_messy",
    "set_d_injection",
    "set_e_subtle",
}

app = FastAPI(
    title="Aplustre Carbon Compliance API",
    description="EU ETS & MRV maritime carbon-compliance agent powered by Gemini and deterministic Python.",
    version="1.0.0",
)

allowed_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:8000").split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

# Firebase Firestore persistence with bounded in-memory fallback
job_store = JobStore()
SESSIONS: dict[str, dict[str, Any]] = {}
SESSION_COOKIE_NAME = "aplustre_session"


def _store_job(job_id: str, payload: dict[str, Any]) -> None:
    job_store.save_job(job_id, payload)


def _validate_magic_bytes(ext: str, data: bytes, filename: str) -> None:
    if ext == ".pdf" and not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail=f"File '{filename}' is not a valid PDF.")
    if ext == ".png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=400, detail=f"File '{filename}' is not a valid PNG.")
    if ext in {".jpg", ".jpeg"} and not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=400, detail=f"File '{filename}' is not a valid JPEG.")


async def _read_upload_bounded(upload: UploadFile, filename: str) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"File '{filename}' exceeds 10 MB limit.")
        chunks.append(chunk)
    return b"".join(chunks)


def _merge_noon_entries(
    csv_entries: list[NoonEntry],
    pdf_entries: list[NoonEntry],
) -> list[NoonEntry]:
    """Deduplicate noon-report PDF entries against authoritative CSV rows by (date, fuel_grade)."""
    seen = {(e.date, e.fuel_grade) for e in csv_entries}
    merged = list(csv_entries)
    for entry in pdf_entries:
        if (entry.date, entry.fuel_grade) not in seen:
            merged.append(entry)
            seen.add((entry.date, entry.fuel_grade))
    return merged


class HealthResponse(BaseModel):
    status: str
    version: str


class ComplianceJobResponse(BaseModel):
    job_id: str
    sample_set: str | None = None
    demo_cache_used: bool
    bdns: list[BunkerDelivery]
    noon_entries: list[NoonEntry]
    extraction_anomalies: list[Anomaly]
    engine_result: EngineResult
    agent_trace: list[AgentTraceStep]
    explanation: ExplanationResult
    errors: list[str] = []
    input_hashes: dict[str, str] = Field(default_factory=dict)
    calculated_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())


class RecalculateRequest(BaseModel):
    bdns: list[BunkerDelivery]
    noon_entries: list[NoonEntry]
    extraction_anomalies: list[Anomaly] = []
    year: int = Field(default=DEFAULT_REPORTING_YEAR, ge=2024, le=2030)
    eua_price_eur: float = Field(
        default=DEFAULT_EUA_PRICE_EUR, ge=0.0, le=1000.0, allow_inf_nan=False
    )
    demo_cache: bool = True


class StatusResponse(BaseModel):
    gemini_configured: bool
    firebase_configured: bool
    google_client_id: str | None = None
    model: str


class AuthSessionRequest(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    name: str = Field(min_length=1, max_length=120)
    provider: Literal["google", "email"] = "google"


class AuthSessionResponse(BaseModel):
    authenticated: bool
    email: str
    name: str
    provider: str


class GoogleTokenRequest(BaseModel):
    credential: str = Field(min_length=20)


def _set_session_cookie(response: Response, email: str, name: str, provider: str) -> None:
    sid = secrets.token_urlsafe(24)
    SESSIONS[sid] = {"email": email, "name": name, "provider": provider}
    is_https = os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=sid,
        httponly=True,
        secure=is_https,
        samesite="lax",
        max_age=86400,
    )


@app.post("/api/auth/google", response_model=AuthSessionResponse)
def google_bff_login(req: GoogleTokenRequest, response: Response) -> AuthSessionResponse:
    """Official Pattern A (BFF) Google Identity Services ID token verification."""
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not client_id:
        raise HTTPException(
            status_code=503,
            detail="GOOGLE_CLIENT_ID is not configured on the server.",
        )
    try:
        idinfo = google_id_token.verify_oauth2_token(
            req.credential,
            google_requests.Request(),
            client_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=f"Invalid Google ID token: {exc}") from exc

    if not idinfo.get("email_verified"):
        raise HTTPException(status_code=401, detail="Google email is not verified.")

    email = str(idinfo.get("email", "")).lower()
    name = str(idinfo.get("name") or email.split("@")[0])
    _set_session_cookie(response, email=email, name=name, provider="google")
    return AuthSessionResponse(authenticated=True, email=email, name=name, provider="google")


@app.post("/api/auth/session", response_model=AuthSessionResponse)
def create_auth_session(req: AuthSessionRequest, response: Response) -> AuthSessionResponse:
    if "@" not in req.email or "." not in req.email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please provide a valid Google or work email.")
    email = req.email.strip().lower()
    name = req.name.strip()
    _set_session_cookie(response, email=email, name=name, provider=req.provider)
    return AuthSessionResponse(
        authenticated=True,
        email=email,
        name=name,
        provider=req.provider,
    )


@app.get("/api/auth/me", response_model=AuthSessionResponse)
def get_current_session(
    aplustre_session: Annotated[str | None, Cookie()] = None,
) -> AuthSessionResponse:
    if not aplustre_session or aplustre_session not in SESSIONS:
        raise HTTPException(status_code=401, detail="Not authenticated")
    s = SESSIONS[aplustre_session]
    return AuthSessionResponse(
        authenticated=True,
        email=s["email"],
        name=s["name"],
        provider=s["provider"],
    )


@app.post("/api/auth/logout")
def logout_session(
    response: Response,
    aplustre_session: Annotated[str | None, Cookie()] = None,
) -> dict[str, bool]:
    if aplustre_session:
        SESSIONS.pop(aplustre_session, None)
    response.delete_cookie(key=SESSION_COOKIE_NAME)
    return {"logged_out": True}


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    return HealthResponse(status="healthy", version="1.0.0")


@app.get("/api/health/selftest")
def health_selftest() -> dict[str, Any]:
    """Run a tiny deterministic fixture through the engine and verify exact expected math."""
    from engine import run_engine

    sample = load_recorded_sample("set_a_clean")
    res = run_engine(sample.bdns, sample.noon_entries, sample.extraction_anomalies, year=2026, eua_price_eur=70.0)
    ok = (
        res.emissions_tco2 == 2154.79
        and res.in_scope_tco2 == 1100.96
        and res.ets_cost_eur == 77067.01
        and len(res.anomalies) == 0
    )
    if not ok:
        raise HTTPException(status_code=500, detail="Deterministic engine self-test failed.")
    return {
        "status": "ok",
        "emissions_tco2": res.emissions_tco2,
        "in_scope_tco2": res.in_scope_tco2,
        "ets_cost_eur": res.ets_cost_eur,
    }


@app.get("/api/status", response_model=StatusResponse)
def service_status() -> StatusResponse:
    return StatusResponse(
        gemini_configured=is_gemini_configured(),
        firebase_configured=job_store.is_firestore_active(),
        google_client_id=os.getenv("GOOGLE_CLIENT_ID") or None,
        model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
    )


@app.get("/api/jobs")
def list_jobs(limit: int = Query(default=10, ge=1, le=50)) -> list[dict[str, Any]]:
    return job_store.list_recent_jobs(limit=limit)


@app.post("/api/chat", response_model=ChatResponse)
def chat_endpoint(req: ChatRequest) -> ChatResponse:
    engine_res: EngineResult | None = None
    if req.job_id:
        job = job_store.get_job(req.job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        engine_res = EngineResult.model_validate(job["engine_result"])
    return answer_compliance_question(req, engine_result=engine_res)


@app.post("/api/analyze/sample/{set_name}", response_model=ComplianceJobResponse)
def analyze_sample(
    set_name: str,
    demo_cache: bool = Query(default=True),
    year: int = Query(default=DEFAULT_REPORTING_YEAR, ge=2024, le=2030),
    eua_price_eur: float = Query(default=DEFAULT_EUA_PRICE_EUR, ge=0.0, le=1000.0),
) -> ComplianceJobResponse:
    if set_name not in ALLOWED_SAMPLE_SETS:
        raise HTTPException(status_code=404, detail=f"Unknown sample set: {set_name}")

    set_dir = FIXTURES_DIR / set_name
    used_cache = demo_cache
    input_hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(set_dir.iterdir())
        if p.is_file() and p.suffix.lower() in ALLOWED_EXTENSIONS
    }

    if demo_cache:
        extracted = load_recorded_sample(set_name)
    else:
        extracted = _extract_directory_live(set_dir)
        if extracted.errors:
            raise HTTPException(
                status_code=502,
                detail=f"Live extraction failed for {set_name}: {'; '.join(extracted.errors)}",
            )

    engine_result, trace = run_compliance_agent(
        bdns=extracted.bdns,
        log_entries=extracted.noon_entries,
        extra_anomalies=extracted.extraction_anomalies,
        year=year,
        eua_price_eur=eua_price_eur,
        use_live_agent=not used_cache,
    )
    explanation = generate_explanation(engine_result, use_live=not used_cache)

    job_id = secrets.token_urlsafe(12)
    resp = ComplianceJobResponse(
        job_id=job_id,
        sample_set=set_name,
        demo_cache_used=used_cache,
        bdns=extracted.bdns,
        noon_entries=extracted.noon_entries,
        extraction_anomalies=extracted.extraction_anomalies,
        engine_result=engine_result,
        agent_trace=trace,
        explanation=explanation,
        errors=extracted.errors,
        input_hashes=input_hashes,
        calculated_at=datetime.now(UTC).isoformat(),
    )
    _store_job(job_id, resp.model_dump())
    return resp


def _extract_directory_live(set_dir: Path) -> ExtractionResult:
    bdns: list[BunkerDelivery] = []
    noon_entries: list[NoonEntry] = []
    anomalies: list[Anomaly] = []
    errors: list[str] = []

    for path in sorted(set_dir.iterdir()):
        ext = path.suffix.lower()
        if ext == ".csv":
            entries, csv_anoms = parse_fuel_log_csv(path.read_bytes(), path.name)
            noon_entries.extend(entries)
            anomalies.extend(csv_anoms)
        elif "bdn" in path.name.lower() and ext in {".pdf", ".jpg", ".jpeg", ".png"}:
            mime = "application/pdf" if ext == ".pdf" else f"image/{ext.lstrip('.')}"
            if mime == "image/jpg":
                mime = "image/jpeg"
            b_list, b_anoms, b_errs = extract_bdn_with_gemini(path.read_bytes(), path.name, mime)
            bdns.extend(b_list)
            anomalies.extend(b_anoms)
            errors.extend(b_errs)

    return ExtractionResult(
        bdns=bdns,
        noon_entries=noon_entries,
        extraction_anomalies=anomalies,
        errors=errors,
    )


@app.post("/api/analyze/upload", response_model=ComplianceJobResponse)
async def analyze_upload(
    files: Annotated[list[UploadFile], File()],
    demo_cache: Annotated[bool, Form()] = False,
    year: Annotated[int, Form(ge=2024, le=2030)] = DEFAULT_REPORTING_YEAR,
    eua_price_eur: Annotated[float, Form(ge=0.0, le=1000.0)] = DEFAULT_EUA_PRICE_EUR,
) -> ComplianceJobResponse:
    if not files:
        raise HTTPException(status_code=400, detail="No files uploaded.")
    if len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(status_code=400, detail=f"Too many files (max {MAX_UPLOAD_FILES}).")

    bdns: list[BunkerDelivery] = []
    csv_entries: list[NoonEntry] = []
    pdf_entries: list[NoonEntry] = []
    anomalies: list[Anomaly] = []
    errors: list[str] = []
    input_hashes: dict[str, str] = {}

    staged: list[tuple[str, str, bytes]] = []
    for f in files:
        filename = Path(f.filename or "upload").name
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}' for {filename}. Allowed: pdf, png, jpg, csv.",
            )
        raw = await _read_upload_bounded(f, filename)
        _validate_magic_bytes(ext, raw, filename)
        input_hashes[filename] = hashlib.sha256(raw).hexdigest()
        staged.append((filename, ext, raw))

    def _process_one(filename: str, ext: str, raw: bytes) -> dict[str, Any]:
        if ext == ".csv":
            entries, csv_anoms = parse_fuel_log_csv(raw, filename)
            return {"kind": "csv", "entries": entries, "anomalies": csv_anoms, "errors": []}
        if "noon" in filename.lower() and ext == ".pdf":
            n_entries, n_errs = extract_noon_pdf_with_gemini(raw, filename)
            return {"kind": "noon_pdf", "entries": n_entries, "anomalies": [], "errors": n_errs}
        mime = (
            "application/pdf"
            if ext == ".pdf"
            else ("image/png" if ext == ".png" else "image/jpeg")
        )
        b_list, b_anoms, b_errs = extract_bdn_with_gemini(raw, filename, mime)
        return {"kind": "bdn", "bdns": b_list, "anomalies": b_anoms, "errors": b_errs}

    try:
        results = await asyncio.gather(
            *(asyncio.to_thread(_process_one, fn, ext, raw) for fn, ext, raw in staged)
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    for item in results:
        if item["kind"] == "csv":
            csv_entries.extend(item["entries"])
        elif item["kind"] == "noon_pdf":
            pdf_entries.extend(item["entries"])
        else:
            bdns.extend(item["bdns"])
        anomalies.extend(item["anomalies"])
        errors.extend(item["errors"])

    noon_entries = _merge_noon_entries(csv_entries, pdf_entries)

    use_agent_loop = (not demo_cache) and (os.getenv("ENABLE_AGENT_LOOP", "").lower() == "true")
    engine_result, trace = run_compliance_agent(
        bdns=bdns,
        log_entries=noon_entries,
        extra_anomalies=anomalies,
        year=year,
        eua_price_eur=eua_price_eur,
        use_live_agent=use_agent_loop,
    )
    explanation = generate_explanation(engine_result, use_live=not demo_cache)

    job_id = secrets.token_urlsafe(12)
    resp = ComplianceJobResponse(
        job_id=job_id,
        sample_set=None,
        demo_cache_used=demo_cache,
        bdns=bdns,
        noon_entries=noon_entries,
        extraction_anomalies=anomalies,
        engine_result=engine_result,
        agent_trace=trace,
        explanation=explanation,
        errors=errors,
        input_hashes=input_hashes,
        calculated_at=datetime.now(UTC).isoformat(),
    )
    _store_job(job_id, resp.model_dump())
    return resp


@app.post("/api/recalculate", response_model=ComplianceJobResponse)
def recalculate(req: RecalculateRequest) -> ComplianceJobResponse:
    engine_result, trace = run_compliance_agent(
        bdns=req.bdns,
        log_entries=req.noon_entries,
        extra_anomalies=req.extraction_anomalies,
        year=req.year,
        eua_price_eur=req.eua_price_eur,
        use_live_agent=not req.demo_cache,
    )
    explanation = generate_explanation(engine_result, use_live=not req.demo_cache)
    job_id = secrets.token_urlsafe(12)
    resp = ComplianceJobResponse(
        job_id=job_id,
        sample_set=None,
        demo_cache_used=req.demo_cache,
        bdns=req.bdns,
        noon_entries=req.noon_entries,
        extraction_anomalies=req.extraction_anomalies,
        engine_result=engine_result,
        agent_trace=trace,
        explanation=explanation,
    )
    _store_job(job_id, resp.model_dump())
    return resp


@app.get("/api/report/{job_id}")
def download_report(
    job_id: str,
    format: Literal["html", "md"] = Query(default="html"),
):
    job = job_store.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    engine_res = EngineResult.model_validate(job["engine_result"])
    explanation = ExplanationResult.model_validate(job["explanation"])
    trace = [AgentTraceStep.model_validate(t) for t in job["agent_trace"]]

    if format == "md":
        content = render_markdown_report(engine_res, explanation, trace)
        return PlainTextResponse(
            content,
            headers={
                "Content-Disposition": f'attachment; filename="aplustre_draft_{job_id}.md"',
                "X-Content-Type-Options": "nosniff",
            },
        )
    html = render_html_report(engine_res, explanation, trace)
    return HTMLResponse(
        html,
        headers={
            "Content-Disposition": f'attachment; filename="aplustre_draft_{job_id}.html"',
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/sample-file/{set_name}/{filename}")
def get_sample_file(set_name: str, filename: str):
    if set_name not in ALLOWED_SAMPLE_SETS:
        raise HTTPException(status_code=404, detail="Unknown sample set")
    safe_name = Path(filename).name
    if Path(safe_name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=404, detail="File not found")
    target = (FIXTURES_DIR / set_name / safe_name).resolve()
    if not target.is_file() or target.parent != (FIXTURES_DIR / set_name).resolve():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(target)


# Serve frontend build if dist folder exists
frontend_dist = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")
if os.path.exists(frontend_dist):
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="static")
