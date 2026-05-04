"""Unit tests for the CSV ingest parsers."""

from __future__ import annotations

import io
from datetime import datetime, timedelta

import pandas as pd
import pytest

from app.services.ingest import IngestError, parse_noise, parse_weather


def _noise_csv(minutes: int = 15, rows: int = 8) -> bytes:
    base = datetime(2026, 5, 4, 8, 0)
    lines = ["timestamp,dB"]
    for i in range(rows):
        ts = base + timedelta(minutes=i * minutes)
        lines.append(f"{ts.isoformat()},{45 + (i % 5)}")
    return "\n".join(lines).encode()


def _weather_csv(minutes: int = 10, rows: int = 12) -> bytes:
    base = datetime(2026, 5, 4, 8, 0)
    lines = ["timestamp,wind_speed,rainfall"]
    for i in range(rows):
        ts = base + timedelta(minutes=i * minutes)
        lines.append(f"{ts.isoformat()},{2 + 0.1 * i},{0.0 if i % 3 else 0.2}")
    return "\n".join(lines).encode()


def test_parse_noise_ok():
    parsed = parse_noise("noise.csv", _noise_csv())
    assert list(parsed.df.columns) == ["ts", "db_level", "lmax", "lmin", "la10", "la90"]
    assert len(parsed.df) == 8
    assert parsed.df["db_level"].dtype.kind == "f"
    # Optional indices missing from the source -> NaN
    assert parsed.df["lmax"].isna().all()
    assert parsed.df["la90"].isna().all()


def test_parse_noise_multi_column():
    base = datetime(2026, 3, 4, 15, 0)
    header = "Start Time,LAeq dB,LAFmax dB,LAF90 dB"
    rows = []
    for i in range(8):
        ts = base + timedelta(minutes=15 * i)
        rows.append(f"{ts.isoformat()},{53.2 + i * 0.1},{72.1 + i * 0.1},{49.2 + i * 0.05}")
    csv = ("\n".join([header, *rows])).encode()
    parsed = parse_noise("multi.csv", csv)
    assert len(parsed.df) == 8
    assert parsed.df["db_level"].notna().all()  # LAeq
    assert parsed.df["lmax"].notna().all()  # LAFmax
    assert parsed.df["la90"].notna().all()  # LAF90
    assert parsed.df["lmin"].isna().all()  # not provided
    assert parsed.df["la10"].isna().all()  # not provided


def test_parse_noise_split_date_time_columns():
    """Logger CSV exports often split calendar date and clock like weather files."""
    base = datetime(2026, 3, 4, 8, 0)
    header = "Date,Time,LAeq dB,LAFmax dB"
    rows = []
    for i in range(12):
        ts = base + timedelta(minutes=15 * i)
        rows.append(
            f"{ts.strftime('%d/%m/%Y')},{ts.strftime('%H:%M')},{52 + i * 0.1},{71 + i * 0.1}"
        )
    csv = ("\n".join([header, *rows])).encode()
    parsed = parse_noise("noise.csv", csv)
    assert len(parsed.df) == 12
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=15)
    assert parsed.df["db_level"].notna().all()


def test_parse_noise_wrong_cadence_raises():
    with pytest.raises(IngestError):
        parse_noise("noise.csv", _noise_csv(minutes=5))


def test_parse_weather_ok():
    parsed = parse_weather("weather.csv", _weather_csv())
    assert set(parsed.df.columns) == {"ts", "wind_speed", "rainfall"}
    assert len(parsed.df) == 12


def test_parse_weather_accepts_fifteen_minute_spacing():
    """Many stations export weather on the same quarter-hour grid as noise."""
    base = datetime(2026, 5, 4, 8, 0)
    lines = ["timestamp,wind_speed,rainfall"]
    for i in range(10):
        ts = base + timedelta(minutes=15 * i)
        lines.append(f"{ts.isoformat()},{2 + 0.1 * i},0")
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 10
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=15)


def test_parse_weather_prefers_ten_minute_timestamp_when_multiple_columns():
    """Exports often include noise DateTime (15 min) alongside weather times (10 min)."""
    base = datetime(2026, 3, 4, 15, 0)
    lines = ["DateTime,Start Time,Wind Speed,Rain mm"]
    for i in range(12):
        noise_ts = base + timedelta(minutes=15 * i)
        weather_ts = base + timedelta(minutes=10 * i)
        lines.append(
            f"{noise_ts.strftime('%d/%m/%Y %H:%M')},{weather_ts.strftime('%d/%m/%Y %H:%M')},{1 + i % 3},0"
        )
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 12
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=10)


def test_parse_noise_prefers_fifteen_minute_timestamp_when_multiple_columns():
    base = datetime(2026, 3, 4, 15, 0)
    header = "DateTime,Start Time,LAeq dB"
    rows = []
    for i in range(8):
        noise_ts = base + timedelta(minutes=15 * i)
        weather_ts = base + timedelta(minutes=10 * i)
        rows.append(
            f"{weather_ts.strftime('%d/%m/%Y %H:%M')},{noise_ts.strftime('%d/%m/%Y %H:%M')},{50 + i}"
        )
    csv = ("\n".join([header, *rows])).encode()
    parsed = parse_noise("noise.csv", csv)
    assert len(parsed.df) == 8
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=15)


def test_parse_weather_dayfirst_dates():
    base = datetime(2026, 3, 4, 15, 0)
    lines = ["DateTime,Wind Speed,Rain [mm]"]
    for i in range(12):
        ts = base + timedelta(minutes=10 * i)
        lines.append(f"{ts.strftime('%d/%m/%Y %H:%M')},{2 + i % 3},0")
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 12
    assert parsed.df["ts"].iloc[0].month == 3
    assert parsed.df["ts"].iloc[0].day == 4


def test_parse_weather_dot_dates():
    base = datetime(2026, 3, 4, 15, 0)
    lines = ["DateTime,Wind Speed,Rain [mm]"]
    for i in range(8):
        ts = base + timedelta(minutes=10 * i)
        lines.append(f"{ts.strftime('%d.%m.%Y %H:%M')},{1 + i},0")
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 8
    assert parsed.df["ts"].iloc[0].month == 3


def test_parse_weather_split_bracket_date_time_headers():
    csv = (
        "[YYYY-MM-DD],[hh:mm:ss],Wind Speed,Rain mm\n"
        "2026-03-04,15:00:00,1.2,0.0\n"
        "2026-03-04,15:10:00,1.4,0.0\n"
    ).encode()
    parsed = parse_weather("weather.csv", csv)
    assert len(parsed.df) == 2
    assert parsed.df["ts"].iloc[0].hour == 15

def test_parse_weather_excel_side_by_side_table():
    base = datetime(2026, 3, 4, 15, 0)
    rows = [
        ["Report title", None, None, None, None, None],
        [None, None, None, None, None, None],
        ["Start Time", "LAeq dB", "LAFmax dB", "Start Time", "Wind Speed", "Rain [mm]"],
    ]
    for i in range(12):
        noise_ts = base + timedelta(minutes=15 * i)
        weather_ts = base + timedelta(minutes=10 * i)
        rows.append(
            [
                noise_ts.strftime("%d/%m/%Y %H:%M"),
                50 + i,
                70 + i,
                weather_ts.strftime("%d/%m/%Y %H:%M"),
                1 + (i % 3),
                0.2 if i == 2 else 0,
            ]
        )
    book = io.BytesIO()
    pd.DataFrame(rows).to_excel(book, index=False, header=False)
    parsed = parse_weather("weather.xlsx", book.getvalue())
    assert len(parsed.df) == 12
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=10)
    assert parsed.df["wind_speed"].iloc[0] == 1


def test_parse_weather_requires_wind_or_rain():
    csv = b"timestamp,temperature\n2026-05-04T08:00:00,12.1\n2026-05-04T08:10:00,12.2\n"
    with pytest.raises(IngestError):
        parse_weather("weather.csv", csv)


def test_parse_weather_promotes_header_after_metadata_rows():
    csv = (
        "Weather logger export,,,\n"
        ",Wind mph,Rain mm\n"
        "04/03/2026 10:00,3.2,0\n"
        "04/03/2026 10:10,3.4,0\n"
    ).encode()
    parsed = parse_weather("weather.csv", csv)
    assert len(parsed.df) == 2


def test_parse_weather_blank_first_column_clock_before_wind():
    csv = (
        ",Wind,Rain\n"
        "04/03/2026 10:00,3.2,0\n"
        "04/03/2026 10:10,3.4,0\n"
    ).encode()
    parsed = parse_weather("weather.csv", csv)
    assert len(parsed.df) == 2
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=10)


def test_parse_weather_two_row_header_with_subcategory():
    """SoftwareTest-style export: row 1 sub-header (",,Wind,"), row 2 real header."""
    base = datetime(2026, 3, 4, 0, 10)
    lines = [",,Wind,", "Date,Time,Speed,Rain [mm]"]
    for i in range(20):
        ts = base + timedelta(minutes=10 * i)
        lines.append(
            f"{ts.strftime('%d/%m/%Y')},{ts.strftime('%H:%M')},{i % 4},{0 if i % 5 else 0.2}"
        )
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 20
    assert parsed.df["ts"].iloc[1] - parsed.df["ts"].iloc[0] == timedelta(minutes=10)
    assert parsed.df["ts"].iloc[0].hour == 0
    assert parsed.df["ts"].iloc[0].minute == 10


def test_parse_weather_skips_non_timestamp_footer_row():
    base = datetime(2026, 5, 4, 8, 0)
    lines = ["timestamp,wind_speed,rainfall"]
    for i in range(8):
        ts = base + timedelta(minutes=10 * i)
        lines.append(f"{ts.isoformat()},{2},0")
    lines.append("Total / invalid,9,9")
    parsed = parse_weather("weather.csv", "\n".join(lines).encode())
    assert len(parsed.df) == 8

