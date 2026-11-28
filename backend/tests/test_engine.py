"""Unit tests for the pure-Python deterministic compliance engine."""

import ast
import csv
import json
from pathlib import Path

from engine import run_engine
from engine.emissions import calculate_emissions
from engine.ets import calculate_ets_cost
from engine.fueleu import calculate_fueleu_indicative
from engine.reconcile import reconcile_receipts
from engine.rob_check import check_date_gaps, check_rob_continuity
from models import BunkerDelivery, ExtractedField, NoonEntry, SourceRef

FIXTURES_DIR = Path(__file__).parent / "fixtures"
ENGINE_DIR = Path(__file__).parent.parent / "engine"


def _field(value, unit: str | None = None, doc: str = "bdn.pdf", loc: str = "page 1") -> ExtractedField:
    return ExtractedField(
        value=value,
        unit=unit,
        confidence=0.99,
        source=SourceRef(source_document=doc, source_location=loc, raw_text_snippet=str(value)),
    )


def _load_bdns_from_gt(set_dir: str) -> list[BunkerDelivery]:
    gt = json.loads((FIXTURES_DIR / set_dir / "ground_truth.json").read_text(encoding="utf-8"))
    bdns = []
    for item in gt["bdn_expected"]:
        loc = f"page {item.get('page', 1)}"
        bdns.append(
            BunkerDelivery(
                bdn_no=_field(item["bdn_no"], None, "bdn.pdf", loc),
                fuel_grade=_field(item["fuel_grade"], None, "bdn.pdf", loc),
                quantity_mt=_field(item["quantity_mt"], "MT", "bdn.pdf", loc),
                delivery_date=_field(item["delivery_date"], None, "bdn.pdf", loc),
                port=_field(item["port"], None, "bdn.pdf", loc),
            )
        )
    return bdns


def _load_clean_csv(set_dir: str) -> list[NoonEntry]:
    csv_path = FIXTURES_DIR / set_dir / "fuel_log.csv"
    entries: list[NoonEntry] = []
    with csv_path.open(encoding="utf-8") as f:
        for row_num, row in enumerate(csv.DictReader(f), start=2):
            entries.append(
                NoonEntry(
                    date=row["date"],
                    status=row["status"],
                    position_or_port=row["position_or_port"],
                    leg=row["leg"],  # type: ignore[arg-type]
                    fuel_grade=row["fuel_grade"],  # type: ignore[arg-type]
                    me_mt=float(row["me_mt"]),
                    ae_mt=float(row["ae_mt"]),
                    boiler_mt=float(row["boiler_mt"]),
                    total_mt=float(row["total_mt"]),
                    received_mt=float(row["received_mt"]),
                    rob_mt=float(row["rob_mt"]),
                    remarks=row.get("remarks") or None,
                    source=SourceRef(
                        source_document="fuel_log.csv",
                        source_location=f"row {row_num} ({row['date']} {row['fuel_grade']})",
                        raw_text_snippet=f"total={row['total_mt']}, received={row['received_mt']}, rob={row['rob_mt']}",
                    ),
                )
            )
    return entries


def test_engine_imports_no_forbidden_modules() -> None:
    """Enforce architecture rule: engine/ imports nothing from extraction, agent, explain, or network libs."""
    forbidden = {"extraction", "agent", "explain", "google", "httpx", "requests", "urllib"}
    for py_file in ENGINE_DIR.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    assert top not in forbidden, f"{py_file.name} imports forbidden module {top}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                top = node.module.split(".")[0]
                assert top not in forbidden, f"{py_file.name} imports forbidden module {top}"


def test_set_a_clean_no_anomalies_and_exact_emissions() -> None:
    """Set A: 999.5 vs 1,000.000 MT (-0.05%) -> 0 anomalies; exact ETS math.

    Hand computation:
      VLSFO extra_eu: 623.1 MT * 3.151 = 1963.3881 tCO2 (50% scope -> 981.69405 tCO2)
      MGO extra_eu:   38.0 MT  * 3.206 = 121.8280 tCO2  (50% scope -> 60.9140 tCO2)
      MGO at_berth:   18.2 MT  * 3.206 = 58.3492 tCO2   (100% scope -> 58.3492 tCO2)
      MGO outside:    3.5 MT   * 3.206 = 11.2210 tCO2   (0% scope -> 0.0 tCO2)
      Total all legs = 2154.7863 -> 2154.79 tCO2
      In-scope       = 1100.95725 -> 1100.96 tCO2
      ETS @ EUR 70   = 1100.95725 * 70.0 = 77067.0075 -> 77067.01 EUR
    """
    bdns = _load_bdns_from_gt("set_a_clean")
    entries = _load_clean_csv("set_a_clean")
    result = run_engine(bdns, entries)

    assert result.anomalies == []
    assert result.emissions_tco2 == 2154.79
    assert result.in_scope_tco2 == 1100.96
    assert result.ets_cost_eur == 77067.01
    assert result.gap_sensitivity is None


def test_set_b_mismatch_critical_gap_and_sensitivity() -> None:
    """Set B: 950.0 vs 1,000.000 MT -> -50.0 MT (-5.0%, critical).

    Hand computation for gap sensitivity:
      50.0 MT * 3.151 = 157.55 tCO2 gross
      50% scope @ EUR 70 = 157.55 * 0.50 * 70 = 5514.25 EUR
      100% scope @ EUR 70 = 157.55 * 1.00 * 70 = 11028.50 EUR
    """
    bdns = _load_bdns_from_gt("set_b_mismatch")
    entries = _load_clean_csv("set_b_mismatch")
    result = run_engine(bdns, entries)

    assert len(result.anomalies) == 1
    anom = result.anomalies[0]
    assert anom.type == "quantity_mismatch"
    assert anom.severity == "critical"
    assert anom.fuel_grade == "VLSFO"
    assert anom.delta_mt == -50.0
    assert anom.delta_pct == -5.0
    assert len(anom.refs) >= 2

    assert result.emissions_tco2 == 2154.79
    assert result.in_scope_tco2 == 1100.96
    assert result.ets_cost_eur == 77067.01
    assert result.gap_sensitivity is not None
    assert result.gap_sensitivity["unreconciled_mt"] == 50.0
    assert result.gap_sensitivity["gross_tco2"] == 157.55
    assert result.gap_sensitivity["eur_if_50pct_scope"] == 5514.25
    assert result.gap_sensitivity["eur_if_100pct_scope"] == 11028.50


def test_set_e_subtle_anomalies_and_emissions() -> None:
    """Set E: -24.0 MT (-2.4%, warning), missing 2026-03-12 (~28.2 MT inferred), ROB +4.5 MT on 2026-03-19.

    Hand computation:
      VLSFO extra_eu: 594.9 MT * 3.151 = 1874.5299 tCO2 (50% scope -> 937.26495 tCO2)
      MGO total = 191.3982 tCO2 (in-scope -> 119.2632 tCO2)
      Total all legs = 2065.9281 -> 2065.93 tCO2
      In-scope       = 1056.52815 -> 1056.53 tCO2
      ETS @ EUR 70   = 1056.52815 * 70 = 73956.9705 -> 73956.97 EUR
    """
    bdns = _load_bdns_from_gt("set_e_subtle")
    entries = _load_clean_csv("set_e_subtle")
    result = run_engine(bdns, entries)

    types = {a.type: a for a in result.anomalies}
    assert set(types.keys()) == {"quantity_mismatch", "date_gap", "rob_inconsistency"}

    assert types["quantity_mismatch"].severity == "warning"
    assert types["quantity_mismatch"].delta_mt == -24.0
    assert types["quantity_mismatch"].delta_pct == -2.4

    assert types["date_gap"].date == "2026-03-12"
    assert types["date_gap"].delta_mt == 28.2

    assert types["rob_inconsistency"].date == "2026-03-19"
    assert types["rob_inconsistency"].fuel_grade == "VLSFO"
    assert types["rob_inconsistency"].delta_mt == 4.5

    assert result.emissions_tco2 == 2065.93
    assert result.in_scope_tco2 == 1056.53
    assert result.ets_cost_eur == 73956.97


def test_reconcile_edge_cases_and_fueleu() -> None:
    """Test zero BDN quantity, missing total_mt fallback, ETS phase-in 2025, and FuelEU."""
    entries = [
        NoonEntry(
            date="2026-03-01",
            leg="intra_eu",
            fuel_grade="VLSFO",
            me_mt=10.0,
            ae_mt=2.0,
            boiler_mt=0.0,
            total_mt=None,
            received_mt=0.0,
            rob_mt=100.0,
        )
    ]
    em = calculate_emissions(entries)
    # 12.0 * 3.151 = 37.812 -> 37.81
    assert em["emissions_tco2"] == 37.81
    assert em["in_scope_tco2"] == 37.81

    # 2025 phase-in = 70%: 37.812 * 0.70 * 70.0 = 1852.788 -> 1852.79
    ets = calculate_ets_cost(em["in_scope_tco2_raw"], year=2025, eua_price_eur=70.0)
    assert ets["phase_in_pct"] == 70
    assert ets["ets_cost_eur"] == 1852.79

    fueleu = calculate_fueleu_indicative(entries)
    assert fueleu["verified"] is False
    assert fueleu["indicative_penalty_eur"] > 0

    assert check_date_gaps(entries) == []
    assert check_rob_continuity(entries) == []
    assert reconcile_receipts([], entries) == []
