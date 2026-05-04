"""Generate richer sample CSVs that exercise the multi-column noise ingest
and the daytime/night-time daily summary.

Run from the repo root:

    python samples/generate_sample.py
"""
from __future__ import annotations

import csv
import math
import random
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
random.seed(20260304)


def diurnal_laeq(ts: datetime) -> float:
    """Plausible 15-min LAeq curve: louder during the day, quieter at night."""
    h = ts.hour + ts.minute / 60.0
    # Centred around 14:00 (peak) with sin curve; baseline 40 dB, swing 16 dB.
    base = 49.0 + 8.0 * math.sin((h - 6.0) / 24.0 * 2 * math.pi)
    # Night-time dip 23:00-07:00.
    if h < 7 or h >= 23:
        base -= 5.0
    # Add some variability.
    return round(base + random.gauss(0, 1.2), 1)


def write_noise(path: Path, start: datetime, hours: int) -> None:
    rows = [["Start Time", "LAeq dB", "LAFmax dB", "LAF90 dB"]]
    n_steps = hours * 4  # 15 min cadence
    for i in range(n_steps):
        ts = start + timedelta(minutes=15 * i)
        laeq = diurnal_laeq(ts)
        # LAFmax usually 8-15 dB above LAeq in environmental noise.
        lmax = round(laeq + random.uniform(8.0, 14.0), 1)
        # LAF90 (background) usually 2-6 dB below LAeq.
        la90 = round(laeq - random.uniform(2.0, 6.0), 1)
        rows.append([ts.strftime("%Y-%m-%d %H:%M:%S"), laeq, lmax, la90])

    with path.open("w", newline="", encoding="utf-8") as fh:
        csv.writer(fh).writerows(rows)


def write_weather(path: Path, start: datetime, hours: int) -> None:
    rows = [["timestamp", "wind_speed", "rainfall"]]
    n_steps = hours * 6  # 10-min cadence
    for i in range(n_steps):
        ts = start + timedelta(minutes=10 * i)
        wind = round(max(0.0, 1.5 + random.gauss(0.6, 0.7)), 1)
        # A few short rain events.
        rain = 0.0
        if 30 < i < 38 or 110 < i < 116:
            rain = round(random.uniform(0.05, 0.6), 2)
        rows.append([ts.strftime("%Y-%m-%d %H:%M:%S"), wind, rain])
    with path.open("w", newline="", encoding="utf-8") as fh:
        csv.writer(fh).writerows(rows)


def main() -> None:
    start = datetime(2026, 3, 4, 15, 0)
    hours = 30  # Spans afternoon, full night, full next day
    write_noise(ROOT / "noise_location_1_full.csv", start, hours)
    write_noise(ROOT / "noise_location_2_full.csv", start, hours)
    write_weather(ROOT / "weather_full.csv", start, hours)
    print(f"Wrote samples (start={start}, hours={hours}) to {ROOT}")


if __name__ == "__main__":
    main()
