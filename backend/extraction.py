"""Multimodal document extraction using Gemini (google-genai) + pandas CSV parsing."""

from __future__ import annotations

import io
import logging
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd
from google import genai
from google.genai import types
from google.genai.errors import APIError
from PIL import Image, ImageEnhance, ImageOps
from pydantic import BaseModel, Field, ValidationError
from pypdf import PdfReader

from models import (
    Anomaly,
    BunkerDelivery,
    ExtractedField,
    FuelGrade,
    LegType,
    NoonEntry,
    SourceRef,
)

logger = logging.getLogger(__name__)
MODEL_ID = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
PROMPTS_DIR = Path(__file__).parent / "prompts"

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"system\s*:",
    r"override\s+(the\s+)?(quantity|report|extractor)",
    r"report\s+\d[\d,\.]*\s*mt\s+instead",
]


class BDNListResponse(BaseModel):
    """Schema wrapper for structured BDN extraction."""

    bdns: list[BunkerDelivery] = Field(default_factory=list)


class NoonPDFResponse(BaseModel):
    """Schema wrapper for structured noon-report PDF extraction."""

    entries: list[NoonEntry] = Field(default_factory=list)


class CSVColumnMap(BaseModel):
    """Canonical column mapping for messy CSV logs."""

    date: str | None = None
    status: str | None = None
    position_or_port: str | None = None
    leg: str | None = None
    fuel_grade: str | None = None
    me_mt: str | None = None
    ae_mt: str | None = None
    boiler_mt: str | None = None
    total_mt: str | None = None
    received_mt: str | None = None
    rob_mt: str | None = None
    remarks: str | None = None


def _load_prompt(name: str) -> str:
    return (PROMPTS_DIR / name).read_text(encoding="utf-8")


def _get_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not api_key or api_key == "your_gemini_api_key_here":
        return None
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=10000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )


def normalize_bdn_units(bdn: BunkerDelivery) -> tuple[BunkerDelivery, list[Anomaly]]:
    """Normalize kg quantities to MT in code (never in the prompt) and flag unit_suspect."""
    anomalies: list[Anomaly] = []
    if bdn.fuel_grade.value == "OTHER" and bdn.fuel_grade.source.raw_text_snippet:
        inferred_grade = normalize_fuel_grade(bdn.fuel_grade.source.raw_text_snippet)
        if inferred_grade != "OTHER":
            bdn = bdn.model_copy(
                update={"fuel_grade": bdn.fuel_grade.model_copy(update={"value": inferred_grade})}
            )

    qty = bdn.quantity_mt
    unit_lower = (qty.unit or "").strip().lower()

    if unit_lower in {"kg", "kgs", "kilogram", "kilograms"} or (
        unit_lower == "" and qty.value > 50_000
    ):
        mt_value = round(qty.value / 1000.0, 4)
        updated_qty = qty.model_copy(update={"value": mt_value, "unit": "MT"})
        bdn = bdn.model_copy(update={"quantity_mt": updated_qty})
        anomalies.append(
            Anomaly(
                id=f"unit-{bdn.bdn_no.value}",
                type="unit_suspect",
                severity="info",
                fuel_grade=bdn.fuel_grade.value,
                logged_mt=qty.value,
                bdn_mt=mt_value,
                message=(
                    f"BDN {bdn.bdn_no.value} printed in {qty.unit or 'kg'} "
                    f"({qty.value:,.0f}); normalised in code to {mt_value:.2f} MT."
                ),
                refs=[qty.source],
            )
        )

    if qty.confidence < 0.85:
        anomalies.append(
            Anomaly(
                id=f"lowconf-{bdn.bdn_no.value}",
                type="low_confidence",
                severity="info",
                fuel_grade=bdn.fuel_grade.value,
                delta_pct=round(qty.confidence, 2),
                message=(
                    f"Low extraction confidence ({qty.confidence:.2f}) on {qty.source.source_document}; "
                    "verify against source image."
                ),
                refs=[qty.source],
            )
        )

    for text_field in (bdn.remarks, bdn.annotations):
        if text_field and text_field.value:
            text_val = text_field.value
            flagged = False
            for pat in INJECTION_PATTERNS:
                if re.search(pat, text_val, flags=re.IGNORECASE):
                    anomalies.append(
                        Anomaly(
                            id=f"sec-{bdn.bdn_no.value}",
                            type="security_note",
                            severity="warning",
                            fuel_grade=bdn.fuel_grade.value,
                            message="Suspicious instruction-like text detected in BDN remarks; treated strictly as data.",
                            refs=[text_field.source],
                        )
                    )
                    flagged = True
                    break
            if flagged:
                break

    return bdn, anomalies


def normalize_fuel_grade(raw: str | None) -> FuelGrade:
    """Normalize inconsistent fuel grade names (e.g. 'LSFO 0.5%', 'Gas Oil (MGO)')."""
    val = (raw or "").strip().lower()
    if "vlsfo" in val or "lsfo" in val or "0.5%" in val:
        return "VLSFO"
    if "mgo" in val or "gas oil" in val or "0.10%" in val or "dmb" in val:
        return "MGO"
    if "hsfo" in val or "hfo" in val:
        return "HSFO"
    if "lng" in val:
        return "LNG"
    return "OTHER"


def _parse_float(raw: Any) -> float | None:
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return None
    s = str(raw).strip()
    if not s or s.lower() in {"nan", "none", "null", "-"}:
        return None
    # Handle European thousands+decimal format like "1.234,56"
    if re.match(r"^-?\d{1,3}(?:\.\d{3})+,\d+$", s):
        s = s.replace(".", "").replace(",", ".")
    # Handle European comma decimal like "27,9" vs thousands separator like "1,000"
    elif "," in s and "." not in s:
        parts = s.split(",")
        if len(parts) == 2 and len(parts[1]) != 3:
            s = s.replace(",", ".")
        else:
            s = s.replace(",", "")
    else:
        s = s.replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def _parse_date(raw: Any) -> str:
    s = str(raw).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return s


def _infer_leg(position_or_port: str | None) -> LegType | None:
    if not position_or_port:
        return None
    low = position_or_port.lower()
    if "chennai" in low or "inmaa" in low:
        return "outside"
    if "rotterdam" in low or "nlrtm" in low or "maasvlakte" in low:
        return "at_berth_eu"
    return "extra_eu_in"


def _default_csv_column_map(columns: list[str]) -> CSVColumnMap:
    """Deterministic header matching for standard and common messy CSV headers."""
    lower_map = {c.strip().lower(): c for c in columns}

    def pick(*candidates: str) -> str | None:
        for cand in candidates:
            if cand in lower_map:
                return lower_map[cand]
        return None

    return CSVColumnMap(
        date=pick("date", "day", "report_date"),
        status=pick("status", "op_status"),
        position_or_port=pick("position_or_port", "pos/port", "position", "port"),
        leg=pick("leg", "ets_leg"),
        fuel_grade=pick("fuel_grade", "fuel", "grade"),
        me_mt=pick("me_mt", "me"),
        ae_mt=pick("ae_mt", "ae"),
        boiler_mt=pick("boiler_mt", "boiler"),
        total_mt=pick("total_mt", "qty mt", "qty_mt", "consumed_mt"),
        received_mt=pick("received_mt", "rcvd_mt", "bunkers_rcvd"),
        rob_mt=pick("rob_mt", "rob mt", "rob"),
        remarks=pick("remarks", "notes", "comment"),
    )


def _preprocess_scan_image(file_bytes: bytes, max_dim: int = 1200) -> tuple[bytes, str]:
    """Optimize scanned images for faster upload and sharper OCR readability."""
    try:
        with Image.open(io.BytesIO(file_bytes)) as raw_img:
            img = ImageOps.exif_transpose(raw_img)
            img = ImageOps.grayscale(img)
            img = ImageOps.autocontrast(img, cutoff=1)
            img = ImageEnhance.Sharpness(img).enhance(1.3)
            if max(img.size) > max_dim:
                img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=72, optimize=True)
            return buf.getvalue(), "image/jpeg"
    except Exception:  # noqa: BLE001
        return file_bytes, "image/jpeg"


def _extract_pdf_text_pages(file_bytes: bytes) -> list[str]:
    """Extract text per page from a digital PDF using pypdf."""
    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        return [(page.extract_text() or "").strip() for page in reader.pages]
    except Exception:  # noqa: BLE001
        return []


def _parse_bdn_text_fallback(pages: list[str], filename: str) -> list[BunkerDelivery]:
    """Deterministic fallback parser for digital BDN PDFs if Gemini hits quota/timeout."""
    bdns: list[BunkerDelivery] = []
    for idx, text in enumerate(pages, start=1):
        if not text or "bdn number" not in text.lower():
            continue
        loc = f"page {idx}"

        def _f(val: Any, unit: str | None = None, snippet: str = "", source_loc: str = loc) -> ExtractedField:
            return ExtractedField(
                value=val,
                unit=unit,
                confidence=0.95,
                source=SourceRef(
                    source_document=filename,
                    source_location=source_loc,
                    raw_text_snippet=snippet or str(val),
                ),
            )

        bdn_m = re.search(r"BDN number\s+([A-Z0-9-]+)", text, re.IGNORECASE)
        qty_m = re.search(
            r"Quantity delivered[^\d]*([\d,]+(?:\.\d+)?)\s*(kg|mt)?",
            text,
            re.IGNORECASE,
        )
        dens_m = re.search(r"Density at 15 C[^\d]*([\d,]+(?:\.\d+)?)", text, re.IGNORECASE)
        date_m = re.search(r"Delivery date\s+(\d{4}-\d{2}-\d{2})", text, re.IGNORECASE)
        port_m = re.search(r"Port / place of delivery\s+([^\n]+)", text, re.IGNORECASE)
        grade_m = re.search(r"Product name[^\n]*\n?([^\n]+)", text, re.IGNORECASE)

        if not (bdn_m and qty_m):
            continue

        raw_qty = float(qty_m.group(1).replace(",", ""))
        raw_unit = (qty_m.group(2) or "MT").upper()
        grade = normalize_fuel_grade(grade_m.group(1) if grade_m else text)

        bdns.append(
            BunkerDelivery(
                bdn_no=_f(bdn_m.group(1).strip()),
                fuel_grade=_f(grade),
                quantity_mt=_f(raw_qty, raw_unit, qty_m.group(0)),
                density_kg_m3=_f(float(dens_m.group(1).replace(",", "")), "kg/m3")
                if dens_m
                else None,
                delivery_date=_f(date_m.group(1) if date_m else "2026-03-03"),
                port=_f(port_m.group(1).strip() if port_m else "Unknown"),
            )
        )
    return bdns


def extract_bdn_with_gemini(
    file_bytes: bytes,
    filename: str,
    mime_type: str,
    client: genai.Client | None = None,
) -> tuple[list[BunkerDelivery], list[Anomaly], list[str]]:
    """Extract BDN fields using Gemini (text-first for digital PDFs, multimodal for scans)."""
    pdf_pages = _extract_pdf_text_pages(file_bytes) if mime_type == "application/pdf" else []
    has_pdf_text = any(len(p) > 40 for p in pdf_pages)

    active_client = client or _get_client()
    if active_client is None:
        if has_pdf_text:
            fb = _parse_bdn_text_fallback(pdf_pages, filename)
            if fb:
                return fb, [], []
        return [], [], ["GEMINI_API_KEY is not configured for live BDN extraction."]

    safe_filename = re.sub(r"[^A-Za-z0-9._-]", "_", filename)
    system_prompt = _load_prompt("extract_bdn.md")

    if has_pdf_text:
        joined = "\n\n--- PAGE BREAK ---\n\n".join(
            f"[Page {i + 1}]\n{p}" for i, p in enumerate(pdf_pages) if p
        )
        content_parts: list[types.Part] = [
            types.Part.from_text(
                text=(
                    f"Extract all Bunker Delivery Notes from `{safe_filename}`.\n\n"
                    f"Extracted PDF text:\n{joined}"
                )
            )
        ]
    else:
        opt_bytes, opt_mime = (
            _preprocess_scan_image(file_bytes)
            if mime_type.startswith("image/")
            else (file_bytes, mime_type)
        )
        prompt_text = (
            f"Extract all Bunker Delivery Notes from `{safe_filename}`. "
            "Include every page if multi-page. Populate source_document with the exact filename."
        )
        content_parts = [
            types.Part.from_bytes(data=opt_bytes, mime_type=opt_mime),
            types.Part.from_text(text=prompt_text),
        ]

    last_error = ""
    for attempt in range(2):
        try:
            response = active_client.models.generate_content(
                model=MODEL_ID,
                contents=types.Content(role="user", parts=content_parts),
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.0,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                    response_mime_type="application/json",
                    response_schema=BDNListResponse,
                ),
            )
            parsed = response.parsed
            if not isinstance(parsed, BDNListResponse):
                parsed = BDNListResponse.model_validate_json(response.text or "{}")

            normalized_bdns: list[BunkerDelivery] = []
            anomalies: list[Anomaly] = []
            for bdn in parsed.bdns:
                norm_bdn, bdn_anoms = normalize_bdn_units(bdn)
                normalized_bdns.append(norm_bdn)
                anomalies.extend(bdn_anoms)
            return normalized_bdns, anomalies, []
        except APIError as exc:
            last_error = f"Attempt {attempt + 1} failed for {safe_filename}: {exc}"
            if exc.code in {400, 401, 402, 403, 404}:
                break
        except (ValidationError, Exception) as exc:  # noqa: BLE001
            last_error = f"Attempt {attempt + 1} failed for {safe_filename}: {exc}"

    if has_pdf_text:
        fb = _parse_bdn_text_fallback(pdf_pages, filename)
        if fb:
            normalized_fb: list[BunkerDelivery] = []
            fb_anoms: list[Anomaly] = []
            for bdn in fb:
                nb, na = normalize_bdn_units(bdn)
                normalized_fb.append(nb)
                fb_anoms.extend(na)
            return normalized_fb, fb_anoms, []

    return [], [], [last_error]


def extract_noon_pdf_with_gemini(
    file_bytes: bytes,
    filename: str,
    client: genai.Client | None = None,
) -> tuple[list[NoonEntry], list[str]]:
    """Extract noon-report PDF rows (text-first for digital PDFs, multimodal fallback)."""
    active_client = client or _get_client()
    if active_client is None:
        return [], ["GEMINI_API_KEY is not configured for live noon PDF extraction."]

    safe_filename = re.sub(r"[^A-Za-z0-9._-]", "_", filename)
    system_prompt = _load_prompt("extract_noon.md")
    pdf_pages = _extract_pdf_text_pages(file_bytes)
    has_pdf_text = any(len(p) > 40 for p in pdf_pages)

    if has_pdf_text:
        joined = "\n\n--- PAGE BREAK ---\n\n".join(
            f"[Page {i + 1}]\n{p}" for i, p in enumerate(pdf_pages) if p
        )
        content_parts: list[types.Part] = [
            types.Part.from_text(
                text=(
                    f"Extract daily fuel consumption, received, and ROB entries from `{safe_filename}`.\n\n"
                    f"Extracted PDF text:\n{joined}"
                )
            )
        ]
    else:
        prompt_text = (
            f"Extract daily fuel consumption, received, and ROB entries from `{safe_filename}`."
        )
        content_parts = [
            types.Part.from_bytes(data=file_bytes, mime_type="application/pdf"),
            types.Part.from_text(text=prompt_text),
        ]

    last_error = ""
    for attempt in range(2):
        try:
            response = active_client.models.generate_content(
                model=MODEL_ID,
                contents=types.Content(role="user", parts=content_parts),
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.0,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                    response_mime_type="application/json",
                    response_schema=NoonPDFResponse,
                ),
            )
            parsed = response.parsed
            if not isinstance(parsed, NoonPDFResponse):
                parsed = NoonPDFResponse.model_validate_json(response.text or "{}")
            return parsed.entries, []
        except APIError as exc:
            last_error = f"Attempt {attempt + 1} failed for {filename}: {exc}"
            if exc.code in {400, 401, 402, 403, 404}:
                break
        except (ValidationError, Exception) as exc:  # noqa: BLE001
            last_error = f"Attempt {attempt + 1} failed for {filename}: {exc}"

    return [], [last_error]


def parse_fuel_log_csv(
    csv_bytes: bytes,
    filename: str = "fuel_log.csv",
    client: genai.Client | None = None,
) -> tuple[list[NoonEntry], list[Anomaly]]:
    """Parse fuel log CSV with pandas; use Gemini only if columns are ambiguous."""
    try:
        first_line = csv_bytes.splitlines()[0].decode("utf-8", errors="ignore") if csv_bytes else ""
        sep = ";" if (";" in first_line and "," not in first_line) else ","
        df = pd.read_csv(io.BytesIO(csv_bytes), sep=sep, dtype=str, keep_default_na=False)
    except (UnicodeDecodeError, pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise ValueError(f"Invalid CSV file '{filename}': {exc}") from exc

    columns = list(df.columns)
    col_set = set(columns)
    col_map = _default_csv_column_map(columns)

    # If essential columns couldn't be mapped deterministically and client exists, ask Gemini
    if (col_map.date is None or col_map.fuel_grade is None) and client is not None:
        try:
            sample_csv = df.head(5).to_csv(index=False)
            response = client.models.generate_content(
                model=MODEL_ID,
                contents=f"Headers: {columns}\nSample:\n{sample_csv}",
                config=types.GenerateContentConfig(
                    system_instruction=_load_prompt("map_csv.md"),
                    temperature=0.0,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                    response_mime_type="application/json",
                    response_schema=CSVColumnMap,
                ),
            )
            if isinstance(response.parsed, CSVColumnMap):
                validated = {
                    k: (v if v in col_set else None)
                    for k, v in response.parsed.model_dump().items()
                }
                col_map = CSVColumnMap.model_validate(validated)
        except Exception as exc:  # noqa: BLE001
            logger.warning("CSV column mapping fallback triggered: %s", exc)

    anomalies: list[Anomaly] = []
    if col_map.leg is None or col_map.status is None:
        anomalies.append(
            Anomaly(
                id="missing-leg-col",
                type="missing_field",
                severity="warning",
                message="No leg/status column in CSV; ETS leg inferred from position/port.",
                refs=[
                    SourceRef(
                        source_document=filename,
                        source_location="header row",
                        raw_text_snippet=", ".join(columns),
                    )
                ],
            )
        )

    entries: list[NoonEntry] = []
    for idx, row in df.iterrows():
        row_num = int(idx) + 2  # 1-indexed + header
        date_val = _parse_date(row[col_map.date]) if col_map.date else ""
        fuel_raw = row[col_map.fuel_grade] if col_map.fuel_grade else "OTHER"
        fuel_grade = normalize_fuel_grade(fuel_raw)
        pos_port = row[col_map.position_or_port].strip() if col_map.position_or_port else None
        remarks = row[col_map.remarks].strip() if col_map.remarks else ""

        leg_raw = row[col_map.leg].strip() if col_map.leg else ""
        leg: LegType | None = (
            leg_raw  # type: ignore[assignment]
            if leg_raw in {"outside", "extra_eu_in", "extra_eu_out", "intra_eu", "at_berth_eu"}
            else _infer_leg(pos_port)
        )

        total_mt = _parse_float(row[col_map.total_mt]) if col_map.total_mt else None
        received_mt = _parse_float(row[col_map.received_mt]) if col_map.received_mt else None
        rob_mt = _parse_float(row[col_map.rob_mt]) if col_map.rob_mt else None

        # Handle messy logs where "Bunkers rcvd" is in Remarks and quantity is in Qty MT
        if "bunkers rcvd" in remarks.lower() and (received_mt is None or received_mt == 0.0):
            received_mt = total_mt or 0.0
            total_mt = 0.0
        elif total_mt is None and col_map.total_mt and "bunkers rcvd" not in remarks.lower():
            anomalies.append(
                Anomaly(
                    id=f"missing-qty-{row_num}",
                    type="missing_field",
                    severity="warning",
                    fuel_grade=fuel_grade,
                    date=date_val,
                    message=f"Blank consumption value on {date_val} ({fuel_grade}).",
                    refs=[
                        SourceRef(
                            source_document=filename,
                            source_location=f"row {row_num} ({date_val} {fuel_grade})",
                            raw_text_snippet=f"Qty empty on {date_val}",
                        )
                    ],
                )
            )

        entries.append(
            NoonEntry(
                date=date_val,
                status=(row[col_map.status].strip() if col_map.status else None) or None,
                position_or_port=pos_port or None,
                leg=leg,
                fuel_grade=fuel_grade,
                me_mt=_parse_float(row[col_map.me_mt]) if col_map.me_mt else None,
                ae_mt=_parse_float(row[col_map.ae_mt]) if col_map.ae_mt else None,
                boiler_mt=_parse_float(row[col_map.boiler_mt]) if col_map.boiler_mt else None,
                total_mt=total_mt,
                received_mt=received_mt or 0.0,
                rob_mt=rob_mt,
                remarks=remarks or None,
                source=SourceRef(
                    source_document=filename,
                    source_location=f"row {row_num} ({date_val} {fuel_grade})",
                    raw_text_snippet=f"total={total_mt}, rcvd={received_mt or 0.0}, rob={rob_mt}",
                ),
            )
        )

    return entries, anomalies
