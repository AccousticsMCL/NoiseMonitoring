"""Unit tests for the acoustic statistics."""

from __future__ import annotations

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from app.services.analysis import compute_stats, daily_period_stats


def test_compute_stats_basic():
    levels = [50.0, 52.0, 48.0, 60.0, 55.0]
    excluded = [False, False, False, False, False]
    s = compute_stats(levels, excluded)
    assert s.count_included == 5
    assert s.count_excluded == 0
    assert s.lmin == 48.0
    assert s.lmax == 60.0
    assert s.laeq is not None
    # LAeq should sit between min and max, and (for this narrow spread) closer to the upper end.
    assert s.lmin <= s.laeq <= s.lmax


def test_compute_stats_honours_exclusions():
    levels = [50.0, 200.0, 55.0]  # the 200 dB outlier would otherwise dominate LAeq
    excluded = [False, True, False]
    s = compute_stats(levels, excluded)
    assert s.count_included == 2
    assert s.count_excluded == 1
    assert s.lmax == 55.0
    assert s.laeq is not None and s.laeq < 60.0


def test_compute_stats_all_excluded_returns_none():
    s = compute_stats([50.0, 55.0], [True, True])
    assert s.count_included == 0
    assert s.laeq is None
    assert s.la10 is None
    assert s.la90 is None


def test_la10_la90_convention():
    # L10 = level exceeded 10% of the time = 90th percentile.
    # L90 = level exceeded 90% of the time = 10th percentile.
    levels = list(np.linspace(30.0, 70.0, 101).tolist())
    excluded = [False] * len(levels)
    s = compute_stats(levels, excluded)
    assert s.la10 is not None and s.la90 is not None
    assert math.isclose(s.la10, 66.0, abs_tol=0.5)
    assert math.isclose(s.la90, 34.0, abs_tol=0.5)


def _build_readings(start: datetime, count: int, step_min: int = 15) -> pd.DataFrame:
    rows = []
    for i in range(count):
        ts = start + timedelta(minutes=i * step_min)
        rows.append(
            {
                "ts": ts,
                "db_level": 50.0 + (i % 5),
                "lmax": 65.0 + (i % 4),
                "lmin": 40.0 + (i % 3),
                "la10": 58.0,
                "la90": 45.0,
                "excluded": False,
            }
        )
    return pd.DataFrame(rows)


def test_daily_period_stats_splits_day_and_night():
    # 24h window starting Monday 06:00 -> covers 1 day-period & part of 1 night-period.
    df = _build_readings(datetime(2026, 3, 4, 6, 0), count=4 * 24)
    periods = daily_period_stats(df)

    by_period = {(p.period, p.date.isoformat()) for p in periods}
    assert ("day", "2026-03-04") in by_period
    assert ("night", "2026-03-04") in by_period

    day = next(p for p in periods if p.period == "day" and p.date.isoformat() == "2026-03-04")
    night = next(p for p in periods if p.period == "night" and p.date.isoformat() == "2026-03-04")
    # Daytime window is 16h => 64 fifteen-min samples.
    assert day.count == 64
    assert day.laeq is not None and day.lmax is not None
    # Night-time of 4 March = 23:00 4 Mar -> 07:00 5 Mar (8h => up to 32 samples).
    assert night.count > 0
    assert night.start.time().hour == 23
    assert night.end.time().hour == 7


def test_daily_period_stats_skips_excluded_rows():
    df = _build_readings(datetime(2026, 3, 4, 8, 0), count=8)
    df.loc[df.index[:4], "excluded"] = True
    periods = daily_period_stats(df)
    assert len(periods) == 1  # daytime only
    assert periods[0].count == 4


def test_night_lamax_excludes_weather_discount_intervals():
    """Night-time LAFmax ignores intervals with wind > 5 m/s or rainfall > 0."""
    # Night of 2026-03-04: 23:00 -> 07:00 next day — four 15-min slots at max LAFmax.
    rows = []
    base_night = datetime(2026, 3, 4, 23, 0)
    lamaxes = [70.0, 80.0, 90.0, 55.0]
    winds = [2.0, 6.0, 2.0, 2.0]  # second slot windy — drop its LAmax from aggregate
    rains = [0.0, 0.0, 1.0, 0.0]  # third slot rain — drop its LAmax (90)
    for i in range(4):
        ts = base_night + timedelta(minutes=i * 15)
        rows.append(
            {
                "ts": ts,
                "db_level": 50.0,
                "lmax": lamaxes[i],
                "lmin": 40.0,
                "la10": 58.0,
                "la90": 45.0,
                "excluded": False,
                "wind_speed": winds[i],
                "rainfall": rains[i],
            }
        )
    df = pd.DataFrame(rows)
    periods = daily_period_stats(df)
    night = next(p for p in periods if p.period == "night" and p.date.isoformat() == "2026-03-04")
    # Remaining candidates: 70 and 55 → max 70 (80 and 90 excluded by weather rule).
    assert night.lmax == 70.0


def test_night_lamax_none_when_all_intervals_discounted():
    rows = []
    base_night = datetime(2026, 3, 4, 23, 0)
    for i in range(3):
        ts = base_night + timedelta(minutes=i * 15)
        rows.append(
            {
                "ts": ts,
                "db_level": 51.0,
                "lmax": 60.0 + i,
                "lmin": 40.0,
                "la10": 58.0,
                "la90": 45.0,
                "excluded": False,
                "wind_speed": 10.0,
                "rainfall": 0.0,
            }
        )
    df = pd.DataFrame(rows)
    periods = daily_period_stats(df)
    night = next(p for p in periods if p.period == "night" and p.date.isoformat() == "2026-03-04")
    assert night.lmax is None
