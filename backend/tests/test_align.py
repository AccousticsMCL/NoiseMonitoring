"""Unit tests for the weather -> noise grid alignment."""

from __future__ import annotations

from datetime import datetime, timedelta

import pandas as pd

from app.services.align import align_weather_to_noise


def test_align_weather_onto_noise_grid():
    noise_ts = pd.to_datetime(
        [datetime(2026, 5, 4, 8, 0) + timedelta(minutes=15 * i) for i in range(4)]
    )
    weather = pd.DataFrame(
        {
            "ts": [datetime(2026, 5, 4, 8, 0) + timedelta(minutes=10 * i) for i in range(7)],
            "wind_speed": [2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0],
            "rainfall": [0.0, 0.1, 0.0, 0.2, 0.0, 0.0, 0.3],
        }
    )
    out = align_weather_to_noise(weather, pd.Series(noise_ts))

    assert len(out) == len(noise_ts)
    assert set(out.columns) == {"ts", "wind_speed", "rainfall"}
    # Wind at 08:15 (10 min between samples 2.5 and 3.0) should interpolate to ~2.75.
    first = out.iloc[1]
    assert abs(float(first["wind_speed"]) - 2.75) < 0.01


def test_align_handles_empty_weather():
    noise_ts = pd.to_datetime([datetime(2026, 5, 4, 8, 0)])
    out = align_weather_to_noise(pd.DataFrame(columns=["ts", "wind_speed", "rainfall"]), pd.Series(noise_ts))
    assert len(out) == 1
    assert out["wind_speed"].iloc[0] is None


def test_align_does_not_extrapolate_outside_weather_range():
    noise_ts = pd.to_datetime(
        [datetime(2026, 8, 6, 12, 0) + timedelta(minutes=15 * i) for i in range(3)]
    )
    weather = pd.DataFrame(
        {
            "ts": [datetime(2026, 3, 30, 14, 30) + timedelta(minutes=10 * i) for i in range(5)],
            "wind_speed": [0.4, 0.0, 0.4, 0.0, 0.4],
            "rainfall": [0.0] * 5,
        }
    )
    out = align_weather_to_noise(weather, pd.Series(noise_ts))

    assert out["wind_speed"].isna().all()
    assert out["rainfall"].isna().all()


def test_align_one_minute_weather_onto_noise_grid():
    noise_ts = pd.to_datetime(
        [datetime(2026, 5, 4, 8, 0) + timedelta(minutes=15 * i) for i in range(3)]
    )
    weather = pd.DataFrame(
        {
            "ts": [datetime(2026, 5, 4, 8, 0) + timedelta(minutes=i) for i in range(31)],
            "wind_speed": [2.0 + 0.1 * i for i in range(31)],
            "rainfall": [0.0] * 31,
        }
    )
    weather.loc[weather["ts"] == datetime(2026, 5, 4, 8, 15), "rainfall"] = 0.4
    out = align_weather_to_noise(weather, pd.Series(noise_ts))

    assert len(out) == 3
    # Exact match at 08:15 — wind 2.0 + 0.1*15 = 3.5, rain 0.4
    mid = out.iloc[1]
    assert abs(float(mid["wind_speed"]) - 3.5) < 0.01
    assert abs(float(mid["rainfall"]) - 0.4) < 0.01
