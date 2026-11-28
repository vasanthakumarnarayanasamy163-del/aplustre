"""Pydantic v2 data models for Aplustre."""

from typing import Any, Literal

from pydantic import BaseModel, Field

FuelGrade = Literal["VLSFO", "HSFO", "MGO", "LNG", "OTHER"]
LegType = Literal["outside", "extra_eu_in", "extra_eu_out", "intra_eu", "at_berth_eu"]
AnomalyType = Literal[
    "quantity_mismatch",
    "missing_field",
    "unit_suspect",
    "low_confidence",
    "date_gap",
    "rob_inconsistency",
    "security_note",
]
SeverityType = Literal["info", "warning", "critical"]


class SourceRef(BaseModel):
    """Provenance reference to a specific location in a source document."""

    source_document: str
    source_location: str
    raw_text_snippet: str


class ExtractedField[T](BaseModel):
    """A single extracted field with unit, confidence, and provenance."""

    value: T
    unit: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    source: SourceRef


class BunkerDelivery(BaseModel):
    """Extracted Bunker Delivery Note (BDN) record."""

    bdn_no: ExtractedField[str]
    fuel_grade: ExtractedField[FuelGrade]
    quantity_mt: ExtractedField[float]
    density_kg_m3: ExtractedField[float | None] | None = None
    sulphur_pct: ExtractedField[float | None] | None = None
    water_pct_vv: ExtractedField[float | None] | None = None
    delivery_date: ExtractedField[str]
    port: ExtractedField[str]
    mfm_id: ExtractedField[str | None] | None = None
    seal_marpol: ExtractedField[str | None] | None = None
    remarks: ExtractedField[str | None] | None = None
    annotations: ExtractedField[str | None] | None = None


class NoonEntry(BaseModel):
    """Normalized daily noon report / fuel log row."""

    date: str
    status: str | None = None
    position_or_port: str | None = None
    leg: LegType | None = None
    fuel_grade: FuelGrade
    me_mt: float | None = None
    ae_mt: float | None = None
    boiler_mt: float | None = None
    total_mt: float | None = None
    received_mt: float = 0.0
    rob_mt: float | None = None
    remarks: str | None = None
    source: SourceRef | None = None
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class Anomaly(BaseModel):
    """Deterministic anomaly detected by the Python compliance engine."""

    id: str
    type: AnomalyType
    severity: SeverityType
    fuel_grade: str | None = None
    date: str | None = None
    delta_mt: float | None = None
    delta_pct: float | None = None
    logged_mt: float | None = None
    bdn_mt: float | None = None
    stated_mt: float | None = None
    expected_mt: float | None = None
    message: str
    refs: list[SourceRef] = Field(min_length=1)


class Assumption(BaseModel):
    """Emission factor, scope rule, or price assumption with verification metadata."""

    name: str
    value: str | float | int
    unit: str | None = None
    source: str
    last_verified: str
    verified: bool = False


class EngineResult(BaseModel):
    """Complete deterministic output from the compliance engine."""

    anomalies: list[Anomaly]
    emissions_tco2: float
    in_scope_tco2: float
    ets_cost_eur: float
    consumption_by_grade: dict[str, dict[str, float]] = Field(default_factory=dict)
    gap_sensitivity: dict[str, Any] | None = None
    assumptions: list[Assumption] = Field(default_factory=list)
    fueleu: dict[str, Any] | None = None


class ExtractionResult(BaseModel):
    """Combined extraction output across BDN, noon report, and CSV log."""

    bdns: list[BunkerDelivery] = Field(default_factory=list)
    noon_entries: list[NoonEntry] = Field(default_factory=list)
    extraction_anomalies: list[Anomaly] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)


class AgentTraceStep(BaseModel):
    """Single logged step in the Gemini tool-calling or fallback pipeline."""

    tool_name: str
    inputs: dict[str, Any]
    outputs: dict[str, Any]
    duration_ms: float
    fallback_used: bool = False


class ExplanationResult(BaseModel):
    """Plain-language explanation grounded in EngineResult with number-check status."""

    summary: str
    citations: list[SourceRef] = Field(default_factory=list)
    numbers_verified: bool
    verified_numbers_count: int = 0
    unverified_numbers: list[str] = Field(default_factory=list)
    fallback_used: bool = False
    explanation_source: Literal["gemini", "template_fallback"] = "template_fallback"
