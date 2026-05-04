"""Align the 10-minute weather series onto the 15-minute noise timestamps."""

from __future__ import annotations

import pandas as pd


def align_weather_to_noise(
    weather: pd.DataFrame,  # columns: ts, wind_speed, rainfall
    noise_ts: pd.Series,
) -> pd.DataFrame:
    """Return a DataFrame of weather values evaluated at every noise timestamp.

    Wind speed is interpolated linearly from the nearest 10-minute samples.
    Rainfall (a rate/accumulation value) is taken as the value of the nearest
    10-minute bucket - summing would risk double counting since we don't know
    whether the source reports intervals or instantaneous values.
    """
    if weather.empty:
        return pd.DataFrame(
            {
                "ts": noise_ts,
                "wind_speed": [None] * len(noise_ts),
                "rainfall": [None] * len(noise_ts),
            }
        )

    w = weather.sort_values("ts").copy()
    w["ts"] = pd.to_datetime(w["ts"])
    target = pd.to_datetime(pd.Series(noise_ts, name="ts")).reset_index(drop=True)

    ts_diffs = w["ts"].diff().dropna()
    if len(ts_diffs) > 0:
        med_weather_min = float(ts_diffs.dt.total_seconds().median() / 60.0)
        rain_tol = pd.Timedelta(
            minutes=max(10.0, med_weather_min * 0.5 + 2.0)
        )
    else:
        rain_tol = pd.Timedelta(minutes=10)

    wind_source = w[["ts", "wind_speed"]].copy()
    wind_source["kind"] = "source"
    targets = pd.DataFrame({"ts": target, "wind_speed": pd.NA, "kind": "target"})
    wind = (
        pd.concat([wind_source, targets], ignore_index=True)
        .sort_values(["ts", "kind"])
        .drop_duplicates(subset=["ts"], keep="first")
        .set_index("ts")
        .sort_index()
    )
    wind["wind_speed"] = pd.to_numeric(wind["wind_speed"], errors="coerce")
    wind["wind_speed"] = wind["wind_speed"].interpolate(method="time")
    wind = wind.reindex(target.tolist()).reset_index(drop=True)

    rain = pd.merge_asof(
        pd.DataFrame({"ts": target}),
        w[["ts", "rainfall"]].sort_values("ts"),
        on="ts",
        direction="nearest",
        tolerance=rain_tol,
    )

    out = pd.DataFrame(
        {
            "ts": target,
            "wind_speed": wind["wind_speed"].to_numpy(),
            "rainfall": rain["rainfall"].to_numpy(),
        }
    )
    return out
