"""Deterministic BDN vs. ship log receipt reconciliation."""

from collections import defaultdict

from engine.factors import RECONCILE_CRITICAL_PCT, RECONCILE_WARNING_PCT
from models import Anomaly, BunkerDelivery, NoonEntry, SeverityType, SourceRef


def reconcile_receipts(
    bdns: list[BunkerDelivery],
    log_entries: list[NoonEntry],
    warning_pct: float = RECONCILE_WARNING_PCT,
    critical_pct: float = RECONCILE_CRITICAL_PCT,
) -> list[Anomaly]:
    """Compare BDN delivered quantities against shipboard log received quantities."""
    bdn_totals: dict[str, float] = defaultdict(float)
    bdn_refs: dict[str, list[SourceRef]] = defaultdict(list)
    seen_bdn_nos: dict[str, SourceRef] = {}
    anomalies: list[Anomaly] = []
    idx = 0

    for bdn in bdns:
        bdn_num = bdn.bdn_no.value.strip()
        if bdn_num and bdn_num in seen_bdn_nos:
            idx += 1
            anomalies.append(
                Anomaly(
                    id=f"dup-bdn-{idx}",
                    type="quantity_mismatch",
                    severity="warning",
                    fuel_grade=bdn.fuel_grade.value,
                    bdn_mt=round(bdn.quantity_mt.value, 3),
                    message=f"Duplicate BDN number detected: {bdn_num} ({bdn.fuel_grade.value}).",
                    refs=[seen_bdn_nos[bdn_num], bdn.bdn_no.source],
                )
            )
        elif bdn_num:
            seen_bdn_nos[bdn_num] = bdn.bdn_no.source

        grade_key: str = bdn.fuel_grade.value
        bdn_totals[grade_key] += bdn.quantity_mt.value
        bdn_refs[grade_key].append(bdn.quantity_mt.source)

    log_totals: dict[str, float] = defaultdict(float)
    log_refs: dict[str, list[SourceRef]] = defaultdict(list)

    for entry in log_entries:
        if entry.received_mt > 0:
            entry_grade: str = entry.fuel_grade
            log_totals[entry_grade] += entry.received_mt
            if entry.source is not None:
                log_refs[entry_grade].append(entry.source)
            else:
                log_refs[entry_grade].append(
                    SourceRef(
                        source_document="fuel_log.csv",
                        source_location=f"{entry.date} {entry_grade} received_mt",
                        raw_text_snippet=f"received_mt={entry.received_mt}",
                    )
                )

    for grade_key, bdn_mt in bdn_totals.items():
        if bdn_mt <= 0:
            continue
        if grade_key not in log_totals:
            idx += 1
            anomalies.append(
                Anomaly(
                    id=f"reconcile-{idx}",
                    type="missing_field",
                    severity="info",
                    fuel_grade=grade_key,
                    bdn_mt=round(bdn_mt, 3),
                    message=f"No log receipt to compare for {grade_key} (BDN {bdn_mt:,.3f} MT).",
                    refs=bdn_refs[grade_key],
                )
            )
            continue
        logged_mt = log_totals[grade_key]
        delta_mt = round(logged_mt - bdn_mt, 3)
        delta_pct = round((delta_mt / bdn_mt) * 100.0, 4)
        abs_pct = abs(delta_pct)

        if abs_pct > critical_pct:
            severity: SeverityType = "critical"
        elif abs_pct > warning_pct:
            severity = "warning"
        else:
            continue

        idx += 1
        refs = bdn_refs[grade_key] + log_refs.get(grade_key, [])
        anomalies.append(
            Anomaly(
                id=f"reconcile-{idx}",
                type="quantity_mismatch",
                severity=severity,
                fuel_grade=grade_key,
                delta_mt=delta_mt,
                delta_pct=delta_pct,
                logged_mt=round(logged_mt, 3),
                bdn_mt=round(bdn_mt, 3),
                message=(
                    f"Soundings {logged_mt:.1f} MT vs BDN {bdn_mt:,.3f} MT ({grade_key}): "
                    f"{delta_mt:+.1f} MT ({delta_pct:+.1f}%) gap"
                ),
                refs=refs,
            )
        )

    return anomalies
