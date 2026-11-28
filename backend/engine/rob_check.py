"""Deterministic date-gap and ROB continuity checks."""

from collections import defaultdict
from datetime import date, timedelta
from typing import TypedDict

from engine.factors import ROB_TOLERANCE_MT
from models import Anomaly, NoonEntry, SourceRef


class _DailyBucket(TypedDict):
    consumed: float
    received: float
    rob: float | None
    source: SourceRef


def _aggregate_daily_by_grade(
    log_entries: list[NoonEntry],
) -> dict[str, dict[date, _DailyBucket]]:
    """Aggregate consumed, received, and end-of-day ROB per fuel grade and date."""
    daily: dict[str, dict[date, _DailyBucket]] = defaultdict(dict)

    for entry in log_entries:
        try:
            d = date.fromisoformat(entry.date)
        except ValueError:
            continue
        grade = entry.fuel_grade
        if d not in daily[grade]:
            daily[grade][d] = {
                "consumed": 0.0,
                "received": 0.0,
                "rob": None,
                "source": entry.source
                or SourceRef(
                    source_document="fuel_log.csv",
                    source_location=f"{entry.date} {grade}",
                    raw_text_snippet=f"total={entry.total_mt}, rcvd={entry.received_mt}, rob={entry.rob_mt}",
                ),
            }
        bucket = daily[grade][d]
        consumed = entry.total_mt
        if consumed is None and any(v is not None for v in (entry.me_mt, entry.ae_mt, entry.boiler_mt)):
            consumed = (entry.me_mt or 0.0) + (entry.ae_mt or 0.0) + (entry.boiler_mt or 0.0)
        if consumed is not None:
            bucket["consumed"] += consumed
        bucket["received"] += entry.received_mt or 0.0
        if entry.rob_mt is not None:
            bucket["rob"] = entry.rob_mt
            if entry.source is not None:
                bucket["source"] = entry.source

    return daily


def check_date_gaps(log_entries: list[NoonEntry]) -> list[Anomaly]:
    """Detect missing calendar days in the noon-report log and infer missing consumption."""
    parsed_dates: set[date] = set()
    for e in log_entries:
        if not e.date:
            continue
        try:
            parsed_dates.add(date.fromisoformat(e.date))
        except ValueError:
            continue
    all_dates = sorted(parsed_dates)
    if len(all_dates) < 2:
        return []

    date_set = set(all_dates)
    daily_by_grade = _aggregate_daily_by_grade(log_entries)
    anomalies: list[Anomaly] = []

    curr = all_dates[0] + timedelta(days=1)
    end = all_dates[-1]
    gap_idx = 0
    while curr < end:
        if curr not in date_set:
            gap_idx += 1
            prev_day = curr - timedelta(days=1)
            next_day = curr + timedelta(days=1)
            inferred_note = ""
            inferred_mt: float | None = None

            # Infer missing VLSFO consumption from ROB drop if adjacent days exist
            vlsfo = daily_by_grade.get("VLSFO", {})
            if prev_day in vlsfo and next_day in vlsfo:
                prev_rob = vlsfo[prev_day]["rob"]
                next_rob = vlsfo[next_day]["rob"]
                next_consumed = vlsfo[next_day]["consumed"]
                next_received = vlsfo[next_day]["received"]
                if prev_rob is not None and next_rob is not None:
                    diff = round(prev_rob + next_received - next_consumed - next_rob, 2)
                    if diff > 0:
                        inferred_mt = diff
                        inferred_note = f"; ~{diff:.1f} MT VLSFO consumption inferred from ROB drop"

            anomalies.append(
                Anomaly(
                    id=f"date-gap-{gap_idx}",
                    type="date_gap",
                    severity="warning",
                    date=curr.isoformat(),
                    delta_mt=inferred_mt,
                    message=f"Missing noon report for {curr.isoformat()}{inferred_note}",
                    refs=[
                        SourceRef(
                            source_document="fuel_log.csv",
                            source_location=f"between {prev_day.isoformat()} and {next_day.isoformat()}",
                            raw_text_snippet=f"No log entry found for {curr.isoformat()}",
                        )
                    ],
                )
            )
        curr += timedelta(days=1)

    return anomalies


def check_rob_continuity(
    log_entries: list[NoonEntry],
    tolerance_mt: float = ROB_TOLERANCE_MT,
) -> list[Anomaly]:
    """Verify ROB(prev) + received - consumed == ROB(today) within tolerance.

    Days immediately following a date gap are skipped here because the break
    is already reported by check_date_gaps.
    """
    daily_by_grade = _aggregate_daily_by_grade(log_entries)
    anomalies: list[Anomaly] = []
    idx = 0

    for grade, days_map in daily_by_grade.items():
        sorted_days = sorted(days_map.keys())
        for i in range(1, len(sorted_days)):
            prev_day = sorted_days[i - 1]
            curr_day = sorted_days[i]

            # Skip ROB check across a missing-date gap (handled by check_date_gaps)
            if (curr_day - prev_day).days > 1:
                continue

            prev_rob = days_map[prev_day]["rob"]
            curr_rob = days_map[curr_day]["rob"]
            if prev_rob is None or curr_rob is None:
                continue

            received = days_map[curr_day]["received"]
            consumed = days_map[curr_day]["consumed"]
            expected_rob = prev_rob + received - consumed
            delta = round(curr_rob - expected_rob, 3)

            if abs(delta) > tolerance_mt:
                idx += 1
                ref = days_map[curr_day]["source"]
                anomalies.append(
                    Anomaly(
                        id=f"rob-{idx}",
                        type="rob_inconsistency",
                        severity="warning",
                        fuel_grade=grade,
                        date=curr_day.isoformat(),
                        delta_mt=delta,
                        stated_mt=round(curr_rob, 3),
                        expected_mt=round(expected_rob, 3),
                        message=(
                            f"ROB continuity break on {curr_day.isoformat()} ({grade}): "
                            f"stated {curr_rob:.1f} MT vs expected {expected_rob:.1f} MT "
                            f"({delta:+.1f} MT)"
                        ),
                        refs=[ref],
                    )
                )

    return anomalies
