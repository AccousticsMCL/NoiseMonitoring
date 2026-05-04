"""Acoustic statistics that honour the per-reading ``excluded`` flag.

Conventions:

* ``LAeq`` is energy-averaged from the per-interval LAeq values
  (``10*log10(mean(10**(L/10)))``).
* ``LAFmax`` for an aggregation window is the max of the per-interval
  LAFmax values (or LAeq if LAFmax wasn't supplied).
* ``LAFmin`` is the min of LAFmin values.
* ``LA10`` / ``LA90`` are the per-interval LA10/LA90 values averaged with
  the same arithmetic mean used by typical EIA spreadsheets when the
  meter already supplies them.  When they aren't supplied, they fall
  back to percentiles of the LAeq distribution
  (10th percentile -> LA90, 90th percentile -> LA10).
* Daytime is **07:00-23:00** local (16 h).  Night-time is the
  **23:00 -> 07:00** block, *labelled by the date the night started*.
* For **night-time** periods only, aggregated **LAFmax** ignores intervals where
  aligned weather has wind speed **> 5 m/s** or rainfall **> 0 mm** (same rule as
  the night LAmax chart when ``wind_speed`` / ``rainfall`` columns are present).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Iterable, Sequence

import numpy as np
import pandas as pd

DAYTIME_START = time(7, 0)
DAYTIME_END = time(23, 0)

# Matches frontend ``WEATHER_DISCOUNT``: omit night LAFmax when windy or rainy.
WEATHER_DISCOUNT_WIND_SPEED_MS = 5.0


def _weather_discount_mask(df: pd.DataFrame) -> pd.Series | None:
    """True on rows with wind > 5 m/s or rain > 0 mm (aligned interval).

    Returns ``None`` if weather columns are absent — caller treats as no discounting.
    """
    if "wind_speed" not in df.columns or "rainfall" not in df.columns:
        return None
    wind = pd.to_numeric(df["wind_speed"], errors="coerce")
    rain = pd.to_numeric(df["rainfall"], errors="coerce")
    windy = wind.notna() & (wind > WEATHER_DISCOUNT_WIND_SPEED_MS)
    rainy = rain.notna() & (rain > 0.0)
    return windy | rainy


@dataclass(frozen=True)
class Stats:
    count_included: int
    count_excluded: int
    laeq: float | None
    la10: float | None
    la90: float | None
    lmax: float | None
    lmin: float | None


@dataclass(frozen=True)
class PeriodStats:
    """Stats for a single named period (one daytime or one night)."""

    period: str  # "day" | "night"
    date: date  # start-of-period date (the calendar date the period belongs to)
    start: datetime
    end: datetime
    count: int
    laeq: float | None
    lmax: float | None
    lmin: float | None
    la10: float | None
    la90: float | None


def _laeq(db_values: np.ndarray) -> float:
    if db_values.size == 0:
        return float("nan")
    return float(10.0 * np.log10(np.mean(np.power(10.0, db_values / 10.0))))


def _round(x: float | None, ndigits: int = 1) -> float | None:
    if x is None:
        return None
    if not np.isfinite(x):
        return None
    return round(float(x), ndigits)


def compute_stats(
    db_levels: Iterable[float],
    excluded: Iterable[bool],
) -> Stats:
    db = np.asarray(list(db_levels), dtype=float)
    exc = np.asarray(list(excluded), dtype=bool)

    kept = db[~exc]
    count_kept = int(kept.size)
    count_excluded = int(exc.sum())

    if count_kept == 0:
        return Stats(
            count_included=0,
            count_excluded=count_excluded,
            laeq=None,
            la10=None,
            la90=None,
            lmax=None,
            lmin=None,
        )

    # L10 = level exceeded 10% of the time => 90th percentile.
    # L90 = level exceeded 90% of the time => 10th percentile.
    la10 = float(np.percentile(kept, 90))
    la90 = float(np.percentile(kept, 10))

    return Stats(
        count_included=count_kept,
        count_excluded=count_excluded,
        laeq=_round(_laeq(kept), 2),
        la10=_round(la10, 2),
        la90=_round(la90, 2),
        lmax=_round(float(kept.max()), 2),
        lmin=_round(float(kept.min()), 2),
    )


# ---------------------------------------------------------------------------
# Per-period (daytime / night-time) summaries.
# ---------------------------------------------------------------------------


def _aggregate(
    df: pd.DataFrame,
    *,
    night_lamax_exclude_weather_discount: bool = False,
) -> dict[str, float | None]:
    """Aggregate one period of (already-included) 15-min readings."""
    n = len(df)
    if n == 0:
        return {
            "count": 0,
            "laeq": None,
            "lmax": None,
            "lmin": None,
            "la10": None,
            "la90": None,
        }

    laeq_values = df["db_level"].to_numpy(dtype=float)

    lmax_source = df
    if night_lamax_exclude_weather_discount:
        disc = _weather_discount_mask(df)
        if disc is not None:
            lmax_source = df.loc[~disc]

    lmax: float | None
    if len(lmax_source) == 0:
        lmax = None
    elif "lmax" in lmax_source.columns and lmax_source["lmax"].notna().any():
        lmax = float(lmax_source["lmax"].max(skipna=True))
    else:
        lmax = float(lmax_source["db_level"].max())
    if "lmin" in df and df["lmin"].notna().any():
        lmin = float(df["lmin"].min(skipna=True))
    else:
        lmin = float(laeq_values.min())

    if "la10" in df and df["la10"].notna().any():
        la10 = float(df["la10"].mean(skipna=True))
    else:
        la10 = float(np.percentile(laeq_values, 90))
    if "la90" in df and df["la90"].notna().any():
        la90 = float(df["la90"].mean(skipna=True))
    else:
        la90 = float(np.percentile(laeq_values, 10))

    return {
        "count": n,
        "laeq": _round(_laeq(laeq_values), 1),
        "lmax": _round(lmax, 1) if lmax is not None else None,
        "lmin": _round(lmin, 1),
        "la10": _round(la10, 1),
        "la90": _round(la90, 1),
    }


def daily_period_stats(readings: pd.DataFrame) -> list[PeriodStats]:
    """Group included readings into daytime + night-time periods per day.

    ``readings`` must have columns ``ts`` (tz-aware or naive datetime),
    ``db_level``, ``excluded`` and optionally ``lmax/lmin/la10/la90``.
    Optional aligned ``wind_speed`` and ``rainfall`` (same length as readings)
    exclude intervals from **night-time LAFmax only** when wind > 5 m/s or rain > 0.
    Excluded rows are dropped.
    """
    if readings.empty:
        return []

    df = readings.copy()
    df = df[~df["excluded"].astype(bool)]
    if df.empty:
        return []

    df["ts"] = pd.to_datetime(df["ts"])
    if getattr(df["ts"].dt, "tz", None) is not None:
        df["ts"] = df["ts"].dt.tz_convert(None)
    df = df.sort_values("ts").reset_index(drop=True)

    out: list[PeriodStats] = []

    times = df["ts"]
    first_day: date = times.min().date()
    last_day: date = times.max().date()

    day = first_day
    while day <= last_day:
        # Daytime: [day 07:00, day 23:00)
        d_start = datetime.combine(day, DAYTIME_START)
        d_end = datetime.combine(day, DAYTIME_END)
        d_mask = (df["ts"] >= d_start) & (df["ts"] < d_end)
        if d_mask.any():
            agg = _aggregate(df.loc[d_mask])
            out.append(
                PeriodStats(
                    period="day",
                    date=day,
                    start=d_start,
                    end=d_end,
                    count=int(agg["count"]),
                    laeq=agg["laeq"],
                    lmax=agg["lmax"],
                    lmin=agg["lmin"],
                    la10=agg["la10"],
                    la90=agg["la90"],
                )
            )

        # Night-time: [day 23:00, day+1 07:00) - labelled by the start day.
        n_start = datetime.combine(day, DAYTIME_END)
        n_end = datetime.combine(day + timedelta(days=1), DAYTIME_START)
        n_mask = (df["ts"] >= n_start) & (df["ts"] < n_end)
        if n_mask.any():
            agg = _aggregate(
                df.loc[n_mask],
                night_lamax_exclude_weather_discount=True,
            )
            out.append(
                PeriodStats(
                    period="night",
                    date=day,
                    start=n_start,
                    end=n_end,
                    count=int(agg["count"]),
                    laeq=agg["laeq"],
                    lmax=agg["lmax"],
                    lmin=agg["lmin"],
                    la10=agg["la10"],
                    la90=agg["la90"],
                )
            )

        day += timedelta(days=1)

    return out


def readings_to_dataframe(rows: Sequence) -> pd.DataFrame:
    """Helper: turn a list of ``NoiseReading`` ORM rows into the dataframe
    shape expected by :func:`daily_period_stats`."""
    if not rows:
        return pd.DataFrame(
            columns=["ts", "db_level", "lmax", "lmin", "la10", "la90", "excluded"]
        )
    return pd.DataFrame(
        {
            "ts": [r.ts for r in rows],
            "db_level": [r.db_level for r in rows],
            "lmax": [getattr(r, "lmax", None) for r in rows],
            "lmin": [getattr(r, "lmin", None) for r in rows],
            "la10": [getattr(r, "la10", None) for r in rows],
            "la90": [getattr(r, "la90", None) for r in rows],
            "excluded": [bool(r.excluded) for r in rows],
        }
    )
