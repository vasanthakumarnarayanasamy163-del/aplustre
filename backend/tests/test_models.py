"""Tests validating Pydantic v2 models against Set A and Set B ground truth."""

import json
from pathlib import Path

import pytest

from models import (
    Anomaly,
    Assumption,
    BunkerDelivery,
    EngineResult,
    ExtractedField,
    NoonEntry,
    SourceRef,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"


def _field(value, unit: str | None, doc: str, loc: str, snippet: str = "") -> ExtractedField:
    return ExtractedField(
        value=value,
        unit=unit,
        confidence=0.99,
        source=SourceRef(
            source_document=doc,
            source_location=loc,
            raw_text_snippet=snippet or str(value),
        ),
    )


@pytest.mark.parametrize("set_dir", ["set_a_clean", "set_b_mismatch"])
def test_models_validate_ground_truth(set_dir: str) -> None:
    gt_path = FIXTURES_DIR / set_dir / "ground_truth.json"
    gt = json.loads(gt_path.read_text(encoding="utf-8"))

    bdns = []
    for item in gt["bdn_expected"]:
        page_loc = f"page {item['page']}"
        bdn = BunkerDelivery(
            bdn_no=_field(item["bdn_no"], None, "bdn.pdf", page_loc),
            fuel_grade=_field(item["fuel_grade"], None, "bdn.pdf", page_loc),
            quantity_mt=_field(item["quantity_mt"], "MT", "bdn.pdf", page_loc),
            density_kg_m3=_field(item["density_kg_m3"], "kg/m3", "bdn.pdf", page_loc),
            sulphur_pct=_field(item["sulphur_pct"], "% m/m", "bdn.pdf", page_loc),
            water_pct_vv=_field(item["water_pct_vv"], "% v/v", "bdn.pdf", page_loc),
            delivery_date=_field(item["delivery_date"], None, "bdn.pdf", page_loc),
            port=_field(item["port"], None, "bdn.pdf", page_loc),
            mfm_id=_field(item["mfm_id"], None, "bdn.pdf", page_loc),
            seal_marpol=_field(item["seal_marpol"], None, "bdn.pdf", page_loc),
        )
        bdns.append(bdn)

    assert len(bdns) == 2
    assert bdns[0].fuel_grade.value == "VLSFO"
    assert bdns[0].quantity_mt.value == 1000.0

    anomalies = []
    for idx, anom in enumerate(gt["expected_anomalies"]):
        anomalies.append(
            Anomaly(
                id=f"anom-{idx + 1}",
                type=anom["type"],
                severity=anom["severity"],
                fuel_grade=anom.get("fuel_grade"),
                delta_mt=anom.get("delta_mt"),
                delta_pct=anom.get("delta_pct"),
                message=gt["description"],
                refs=[
                    SourceRef(
                        source_document="bdn.pdf",
                        source_location=ref,
                        raw_text_snippet=ref,
                    )
                    for ref in anom["refs"]
                ],
            )
        )

    calc = gt["expected_calculation"]
    result = EngineResult(
        anomalies=anomalies,
        emissions_tco2=calc["total_tco2_all_legs"],
        in_scope_tco2=calc["in_scope_tco2"],
        ets_cost_eur=calc["ets_cost_eur"],
        gap_sensitivity=calc.get("bdn_gap_sensitivity"),
        assumptions=[
            Assumption(
                name="VLSFO Emission Factor",
                value=calc["assumptions"]["emission_factors_tco2_per_t"]["VLSFO"],
                unit="tCO2/t",
                source="Sample config",
                last_verified="UNVERIFIED",
                verified=False,
            )
        ],
    )

    assert result.emissions_tco2 == 2154.79
    assert result.in_scope_tco2 == 1100.96
    assert result.ets_cost_eur == 77067.01


def test_noon_entry_validation() -> None:
    entry = NoonEntry(
        date="2026-03-04",
        status="AT_SEA",
        position_or_port="Arabian Sea",
        leg="extra_eu_in",
        fuel_grade="VLSFO",
        me_mt=10.7,
        ae_mt=2.6,
        boiler_mt=0.0,
        total_mt=13.3,
        received_mt=950.0,
        rob_mt=1448.7,
    )
    assert entry.received_mt == 950.0
