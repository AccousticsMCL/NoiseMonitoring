"""Parse noise and weather CSV/Excel uploads into normalised DataFrames.

The exact file schema will be refined in Phase 2 once a real example is provided.
For now the parser is tolerant:

* Chooses among timestamp-like columns by matching sample intervals when exports
  contain multiple date/time columns (e.g. noise + weather side-by-side).
  Weather uploads accept **10 or 15** minute spacing (common logger rates); noise
  stays **15** minute.
* For noise data, maps LAeq / optional indices from numeric columns.
* For weather data, looks for columns whose headers contain 'wind' and 'rain'
  (or 'precip').

Raises ``IngestError`` on anything it can't make sense of.
"""

from __future__ import annotations

import io
import re
import warnings
from dataclasses import dataclass

import pandas as pd

NOISE_CADENCE_MINUTES = 15
WEATHER_CADENCE_MINUTES = 10


class IngestError(ValueError):
    """Raised when a file can't be parsed into the expected shape."""


@dataclass(frozen=True)
class ParsedNoise:
    # Columns: ts (UTC-naive), db_level (=LAeq), and optional lmax/lmin/la10/la90
    # (NaN where not present in the source file).
    df: pd.DataFrame


@dataclass(frozen=True)
class ParsedWeather:
    df: pd.DataFrame  # columns: ts, wind_speed, rainfall


def _unnamed_header_fraction(columns: list[object]) -> float:
    if not columns:
        return 1.0
    bad = sum(
        1
        for c in columns
        if str(c).strip() == "" or str(c).lower().startswith("unnamed")
    )
    return bad / len(columns)


def _promote_csv_frame(raw: pd.DataFrame) -> pd.DataFrame | None:
    """Find the most plausible header row in a messy CSV and slice data below.

    Prefers rows that mention both a time/date column AND a wind/rain column
    (the real header row in many logger exports). Falls back to wind/rain‑only
    rows when no combined row exists.
    """
    max_scan = min(25, len(raw))
    candidates: list[tuple[int, int, pd.DataFrame]] = []
    fallback_only_measure: tuple[int, pd.DataFrame] | None = None

    for row_idx in range(max_scan):
        values = raw.iloc[row_idx].fillna("").astype(str).tolist()
        lowered = [v.strip().lower() for v in values]
        has_wind = any(_CSV_PROMOTE_WIND.search(v) for v in lowered)
        has_rain = any(_CSV_PROMOTE_RAIN.search(v) for v in lowered)
        has_time = any(_CSV_PROMOTE_TIME.search(v) for v in lowered)
        if not (has_wind or has_rain):
            continue

        headers: list[str] = []
        seen: dict[str, int] = {}
        for i, value in enumerate(values):
            h = value.strip() or f"Column {i + 1}"
            cnt = seen.get(h, 0)
            seen[h] = cnt + 1
            if cnt:
                h = f"{h}.{cnt}"
            headers.append(h)
        body = raw.iloc[row_idx + 1 :].copy()
        body.columns = [_normalize_column_name(h) for h in headers]
        body = body.dropna(how="all").reset_index(drop=True)
        if body.shape[1] < 2 or len(body) < 1:
            continue

        if has_time:
            score = (
                int(has_wind) + int(has_rain) + sum(1 for v in lowered if v)
            )
            candidates.append((score, row_idx, body))
        elif fallback_only_measure is None:
            fallback_only_measure = (row_idx, body)

    if candidates:
        # Highest score wins; ties go to the earliest row.
        candidates.sort(key=lambda x: (-x[0], x[1]))
        return candidates[0][2]
    if fallback_only_measure is not None:
        return fallback_only_measure[1]
    return None


def _csv_variant_frames(buf: io.BytesIO, sep: str, enc: str) -> list[pd.DataFrame]:
    frames: list[pd.DataFrame] = []
    buf.seek(0)
    try:
        headered = pd.read_csv(buf, sep=sep, encoding=enc)
    except Exception:  # noqa: BLE001
        headered = pd.DataFrame()
    if headered.shape[1] >= 2:
        headered.columns = [_normalize_column_name(c) for c in headered.columns]
        headered = headered.dropna(how="all").reset_index(drop=True)
        if len(headered) >= 1:
            frames.append(headered)

    buf.seek(0)
    try:
        raw = pd.read_csv(buf, sep=sep, encoding=enc, header=None)
    except Exception:  # noqa: BLE001
        raw = pd.DataFrame()
    if raw.shape[1] >= 2:
        promoted = _promote_csv_frame(raw)
        if promoted is not None:
            frames.append(promoted)

    return frames


def _read_any(name: str, data: bytes) -> pd.DataFrame:
    lower = name.lower()
    buf = io.BytesIO(data)
    try:
        if lower.endswith((".xlsx", ".xls")):
            return _read_excel_table(buf)
        # Default: CSV. Try common separators + encodings (Excel/Windows exports).
        best_df: pd.DataFrame | None = None
        best_score = -1
        head = data[:4]
        for sep in (",", ";", "\t"):
            for enc in _csv_encodings(head):
                for df in _csv_variant_frames(buf, sep, enc):
                    if df.shape[1] < 2 or len(df) == 0:
                        continue
                    unnamed_frac = _unnamed_header_fraction(list(df.columns))
                    # Score by useful (non-NaN) cells, not row count, so trailing
                    # empty rows in messy exports don't tip the choice.
                    notna_cells = int(df.notna().sum().sum())
                    bonus = 5_000_000 if unnamed_frac < 0.34 else 0
                    score = bonus + notna_cells
                    if score > best_score:
                        best_score, best_df = score, df
        if best_df is not None:
            return best_df
        raise IngestError(f"Could not parse {name!r} as CSV or Excel")
    except IngestError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise IngestError(f"Failed to read {name!r}: {exc}") from exc


def _csv_encodings(head: bytes) -> tuple[str, ...]:
    """Return candidate CSV text encodings based on BOM / sniffing."""
    if head.startswith(b"\xff\xfe") or head.startswith(b"\xfe\xff"):
        return ("utf-16",)
    if head.startswith(b"\xef\xbb\xbf"):
        return ("utf-8-sig", "utf-8", "cp1252", "latin1")
    return ("utf-8-sig", "utf-8", "cp1252", "latin1")


_ws_re = re.compile(r"\s+")

# Word-ish hints when scanning raw CSV rows for a plausible wind/rain header row.
_CSV_PROMOTE_WIND = re.compile(r"(?<![a-z])wind(?![a-z])")
_CSV_PROMOTE_RAIN = re.compile(r"(?<![a-z])(?:rain(?:fall)?|precip)(?![a-z])")
_CSV_PROMOTE_TIME = re.compile(
    r"(?<![a-z])(?:date|time|timestamp|datetime)(?![a-z])"
)


def _normalize_column_name(col: object) -> str:
    """Strip BOM/whitespace from headers coming from CSV exports."""
    s = str(col).strip()
    if s.startswith("\ufeff"):
        s = s.lstrip("\ufeff").strip()
    return _ws_re.sub(" ", s)


def _read_excel_table(buf: io.BytesIO) -> pd.DataFrame:
    """Read an Excel workbook and promote the most data-like row to headers.

    User examples are report workbooks, not clean database exports: the raw
    tables can start after title rows and can contain both noise and weather
    tables side-by-side. We scan every sheet for a row containing time/date
    plus at least one useful data header, then keep the rows below it.
    """
    sheets = pd.read_excel(buf, sheet_name=None, header=None)
    best: tuple[int, pd.DataFrame] | None = None

    for raw in sheets.values():
        if raw.empty:
            continue
        max_header_row = min(60, len(raw))
        for row_idx in range(max_header_row):
            values = raw.iloc[row_idx].fillna("").astype(str).tolist()
            lowered = [v.strip().lower() for v in values]
            has_time = any(
                any(k in v for k in ("time", "date", "timestamp")) for v in lowered
            )
            has_measure = any(
                any(k in v for k in ("laeq", "laf", "db", "wind", "rain", "precip"))
                for v in lowered
            )
            if not (has_time and has_measure):
                continue

            headers: list[str] = []
            seen: dict[str, int] = {}
            for i, value in enumerate(values):
                header = value.strip() or f"Unnamed {i + 1}"
                count = seen.get(header, 0)
                seen[header] = count + 1
                if count:
                    header = f"{header}.{count}"
                headers.append(header)

            df = raw.iloc[row_idx + 1 :].copy()
            df.columns = headers
            df = df.dropna(how="all").reset_index(drop=True)
            score = int(has_time) + int(has_measure) + min(len(df), 500)
            if best is None or score > best[0]:
                best = (score, df)
            break

    if best is None:
        # Fall back to pandas' default behaviour; parse_noise/parse_weather will
        # raise a more specific error if the shape still can't be understood.
        buf.seek(0)
        return pd.read_excel(buf)

    return best[1]


_TS_INLINE_FORMATS: tuple[str, ...] = (
    "%d/%m/%Y %H:%M:%S",
    "%d/%m/%Y %H:%M",
    "%d.%m.%Y %H:%M:%S",
    "%d.%m.%Y %H:%M",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%d %H:%M",
    "%d-%m-%Y %H:%M:%S",
    "%d-%m-%Y %H:%M",
    "%m/%d/%Y %H:%M:%S",
    "%m/%d/%Y %H:%M",
    "%Y/%m/%d %H:%M:%S",
    "%Y/%m/%d %H:%M",
    "%d-%b-%Y %H:%M:%S",
    "%d-%b-%Y %H:%M",
    "%d-%B-%Y %H:%M:%S",
    "%d-%B-%Y %H:%M",
)


def _strip_tz_to_naive(ts: pd.Series) -> pd.Series:
    if getattr(ts.dt, "tz", None) is None:
        return ts
    try:
        return ts.dt.tz_convert(None)
    except Exception:  # noqa: BLE001
        return ts.dt.tz_localize(None)


def _excel_serial_series(s: pd.Series) -> pd.Series | None:
    num = pd.to_numeric(s, errors="coerce")
    if num.notna().mean() < 0.85:
        return None
    med = float(num.dropna().median())
    if not (18_000 < med < 65_000):
        return None
    ts = pd.to_datetime(num, unit="D", origin="1899-12-30", errors="coerce")
    return _strip_tz_to_naive(ts)


def _prepare_string_datetime_series(s: pd.Series) -> tuple[pd.Series, pd.Series]:
    raw = s.astype(str).str.strip()
    raw = raw.str.replace(_ws_re, " ", regex=True)
    nan_like = raw.str.lower().isin({"nan", "nat", "none", "", "<na>", "(blank)"})
    cleaned = raw.mask(nan_like, pd.NA)
    nonempty_mask = cleaned.notna()
    return cleaned, nonempty_mask


def _leading_four_digit_year(sample: str) -> bool:
    return bool(re.match(r"^\s*(\d{4})", sample))


def _eu_dot_date_first(sample: str) -> bool:
    return bool(re.match(r"^\s*\d{1,2}\.\d{1,2}\.\d{4}", sample))


def _ambiguous_slash_date(sample: str) -> bool:
    if "/" not in sample or _leading_four_digit_year(sample):
        return False
    return bool(re.match(r"^\s*\d{1,2}/\d{1,2}/\d{4}", sample))


def _series_to_datetime(s: pd.Series, *, label: str, strict: bool = True) -> pd.Series:
    """Best-effort parsing for messy Excel/CSV exports."""
    if pd.api.types.is_datetime64_any_dtype(s):
        ts = pd.to_datetime(s, errors="coerce", utc=False)
        ts = _strip_tz_to_naive(ts)
        had_value = s.notna()
        if had_value.any() and int((had_value & ts.isna()).sum()) == 0:
            return ts

    excel_ts = _excel_serial_series(s)
    if excel_ts is not None and excel_ts.notna().mean() >= 0.98:
        return excel_ts

    cleaned, nonempty_mask = _prepare_string_datetime_series(s)
    nonempty_count = int(nonempty_mask.sum())
    if nonempty_count == 0:
        raise IngestError(f"No timestamps found in column {label!r}")

    nonempty_samples = cleaned.loc[nonempty_mask].head(5).tolist()
    first = str(nonempty_samples[0])

    attempts: list[tuple[pd.Series, int]] = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")

        if _eu_dot_date_first(first):
            for fmt, prio in (
                ("%d.%m.%Y %H:%M:%S", 165),
                ("%d.%m.%Y %H:%M", 164),
            ):
                attempts.append(
                    (
                        pd.to_datetime(cleaned, errors="coerce", format=fmt),
                        prio,
                    )
                )

        if _ambiguous_slash_date(first):
            attempts.append(
                (
                    pd.to_datetime(cleaned, errors="coerce", utc=False, dayfirst=True),
                    155,
                )
            )

        attempts.append(
            (
                pd.to_datetime(cleaned, errors="coerce", utc=False),
                125,
            )
        )

        for fmt in _TS_INLINE_FORMATS:
            attempts.append(
                (
                    pd.to_datetime(cleaned, errors="coerce", format=fmt),
                    115,
                )
            )

        if _ambiguous_slash_date(first):
            attempts.append(
                (
                    pd.to_datetime(cleaned, errors="coerce", utc=False, dayfirst=False),
                    75,
                )
            )

        mixed_prio = (
            105
            if not _ambiguous_slash_date(first) and not _eu_dot_date_first(first)
            else 45
        )
        try:
            attempts.append(
                (
                    pd.to_datetime(cleaned, errors="coerce", utc=False, format="mixed"),
                    mixed_prio,
                )
            )
        except (ValueError, TypeError):
            pass

    best: pd.Series | None = None
    best_key: tuple[int, int] = (-1, -1)
    for cand, prio in attempts:
        good = int((nonempty_mask & cand.notna()).sum())
        key = (good, prio)
        if key > best_key:
            best_key = key
            best = cand

    if best is None:
        raise IngestError(f"Could not parse timestamps in column {label!r}")

    best = _strip_tz_to_naive(best)
    failed = int((nonempty_mask & best.isna()).sum())
    if failed:
        allowed_footer = max(2, min(60, nonempty_count // 150))
        if strict or failed > allowed_footer:
            raise IngestError(
                f"Could not parse {failed} timestamps in column {label!r}"
            )
    return best


def _coerce_timestamps(df: pd.DataFrame, col: str, *, strict: bool = True) -> pd.Series:
    return _series_to_datetime(df[col], label=str(col), strict=strict)


_MEASUREMENT_NAME_HINTS: tuple[str, ...] = (
    "wind",
    "rain",
    "precip",
    "speed",
    "direction",
    "temp",
    "humidity",
    "pressure",
    "gust",
)


def _looks_like_measurement_column(name: object) -> bool:
    n = str(name).lower()
    return any(h in n for h in _MEASUREMENT_NAME_HINTS)


def _timestamp_like_candidates(df: pd.DataFrame, ref_col: str | None) -> list[str]:
    cols = list(df.columns)
    name_hints = ("datetime", "timestamp", "time", "date", "yyyy", "hh:mm")
    hits = [c for c in cols if any(k in str(c).lower() for k in name_hints)]
    if not hits:
        return cols[: min(8, len(cols))]

    def sort_key(name: object) -> tuple[int, int]:
        n = str(name).lower()
        priority = 0
        if "datetime" in n:
            priority -= 50
        if "timestamp" in n:
            priority -= 40
        if "start" in n:
            priority -= 10
        dist = 0
        if ref_col is not None and ref_col in cols:
            dist = abs(cols.index(name) - cols.index(ref_col))
        return (priority, dist)

    return sorted(set(hits), key=sort_key)


def _weather_timestamp_candidates(
    df: pd.DataFrame, wind_col: str | None, rain_col: str | None
) -> list[str]:
    """Timestamp-like columns for weather; never guesses wind/rain/speed headers."""
    cols = list(df.columns)
    exclude = {c for c in (wind_col, rain_col) if c is not None}
    ref_col = wind_col or rain_col
    name_hints = (
        "datetime",
        "timestamp",
        "time",
        "date",
        "yyyy",
        "hh:mm",
        "obs",
        "utc",
        "gmt",
        "reading",
        "period",
        "sample",
    )
    hits = [
        c
        for c in cols
        if c not in exclude
        and not _looks_like_measurement_column(c)
        and any(k in str(c).lower() for k in name_hints)
    ]

    def sort_key(name: object) -> tuple[int, int]:
        n = str(name).lower()
        priority = 0
        if "datetime" in n:
            priority -= 50
        if "timestamp" in n:
            priority -= 40
        if "start" in n:
            priority -= 10
        dist = 0
        if ref_col is not None and ref_col in cols:
            dist = abs(cols.index(name) - cols.index(ref_col))
        return (priority, dist)

    if hits:
        return sorted(set(hits), key=sort_key)

    if ref_col and ref_col in cols:
        ri = cols.index(ref_col)
        left = [
            c
            for c in cols[:ri]
            if c not in exclude and not _looks_like_measurement_column(c)
        ]
        if left:
            left.sort(key=lambda c: abs(cols.index(c) - ri))
            return left[:8]

    rest = [
        c
        for c in cols
        if c not in exclude and not _looks_like_measurement_column(c)
    ]
    return rest[: min(8, len(rest))]


def _noise_value_anchor_column(df: pd.DataFrame) -> str | None:
    """Column with the most numeric cells (typically LAeq); used to pick nearby timestamps."""
    best: str | None = None
    best_count = -1
    for c in df.columns:
        coerced = pd.to_numeric(df[c], errors="coerce")
        n = int(coerced.notna().sum())
        if n > best_count:
            best_count = n
            best = c
    return best


def _median_interval_minutes(ts: pd.Series) -> float | None:
    if len(ts) < 2:
        return None
    diffs = ts.sort_values().diff().dropna().dt.total_seconds() / 60.0
    if diffs.empty:
        return None
    return float(diffs.median())


def _column_index_distance(df: pd.DataFrame, col: str, ref: str | None) -> int:
    cols_list = list(df.columns)
    if ref is None or ref not in cols_list:
        return 0
    try:
        return abs(cols_list.index(col) - cols_list.index(ref))
    except ValueError:
        return 0


def _weather_timestamp_pick_rank(
    med: float | None, *, tol: float = 1.0
) -> tuple[int, float]:
    """Sort key for choosing a weather clock column: prefer 10 min, then 15 min."""
    if med is None:
        return (3, 9999.0)
    d10 = abs(med - WEATHER_CADENCE_MINUTES)
    d15 = abs(med - NOISE_CADENCE_MINUTES)
    if d10 <= tol:
        return (0, d10)
    if d15 <= tol:
        return (1, d15)
    return (2, min(d10, d15))


def _pick_weather_parsed_timestamp(
    df: pd.DataFrame,
    *,
    candidates: list[str],
    ref_col: str | None,
) -> tuple[str, pd.Series]:
    successes: list[tuple[str, pd.Series, tuple[int, float], int]] = []
    errors: list[str] = []
    tol = 1.0
    for cand in candidates:
        try:
            ts = _coerce_timestamps(df, cand, strict=False)
        except IngestError as exc:
            errors.append(f"{cand}: {exc}")
            continue
        parsed_n = int(ts.notna().sum())
        if parsed_n < 2:
            errors.append(f"{cand}: too few usable timestamps ({parsed_n})")
            continue
        med = _median_interval_minutes(ts.dropna())
        rank = _weather_timestamp_pick_rank(med, tol=tol)
        dist_ref = _column_index_distance(df, cand, ref_col)
        successes.append((str(cand), ts, rank, dist_ref))

    if not successes:
        tail = "; ".join(errors[:3]) if errors else "unknown"
        raise IngestError(f"Weather timestamps could not be parsed ({tail})")

    acceptable = [x for x in successes if x[2][0] <= 1]
    pool = acceptable if acceptable else successes
    pool.sort(key=lambda x: (x[2][0], x[2][1], x[3]))
    return pool[0][0], pool[0][1]


def _pick_parsed_timestamp_by_expected_cadence(
    df: pd.DataFrame,
    *,
    candidates: list[str],
    ref_col: str | None,
    expected_minutes: int,
    kind_label: str,
) -> tuple[str, pd.Series]:
    """Try timestamp-like columns; prefer median spacing closest to ``expected_minutes``."""
    successes: list[tuple[str, pd.Series, float, int]] = []
    errors: list[str] = []
    for cand in candidates:
        try:
            ts = _coerce_timestamps(df, cand)
        except IngestError as exc:
            errors.append(f"{cand}: {exc}")
            continue
        med = _median_interval_minutes(ts)
        cadence_dist = (
            abs(med - expected_minutes) if med is not None else float("inf")
        )
        dist_ref = _column_index_distance(df, cand, ref_col)
        successes.append((str(cand), ts, cadence_dist, dist_ref))

    if not successes:
        tail = "; ".join(errors[:3]) if errors else "unknown"
        raise IngestError(f"{kind_label} timestamps could not be parsed ({tail})")

    tol = 1.0
    within = [x for x in successes if x[2] <= tol]
    if within:
        within.sort(key=lambda x: (x[2], x[3]))
        name, ts, _, _ = within[0]
        return name, ts

    if len(successes) == 1:
        name, ts, _, _ = successes[0]
        return name, ts

    parts: list[str] = []
    for name, ts, _, _ in successes:
        med = _median_interval_minutes(ts)
        parts.append(f"{name} (~{med:.0f} min)" if med is not None else name)
    raise IngestError(
        f"{kind_label} file has multiple timestamp columns that parsed successfully; "
        f"none matches {expected_minutes}-minute cadence ({', '.join(parts)}). "
        "Drop unrelated date/time columns or split noise and weather into separate files."
    )


def _is_split_date_header(col: object) -> bool:
    s = str(col).strip().lower()
    if "datetime" in s:
        return False
    return (
        ("yyyy-mm-dd" in s)
        or ("yyyy/mm/dd" in s)
        or ("dd/mm/yyyy" in s)
        or ("dd-mm-yyyy" in s)
        or s in {"date", "[date]"}
    )


def _is_split_time_header(col: object) -> bool:
    s = str(col).strip().lower()
    if "datetime" in s:
        return False
    return ("hh:mm" in s) or s in {"time", "[time]"}


def _try_combine_split_date_time(
    df: pd.DataFrame, ref_col: str | None
) -> tuple[pd.Series, frozenset[str]] | None:
    """If the sheet has separate date + time columns, join them for parsing."""
    cols = list(df.columns)
    date_cols = [c for c in cols if _is_split_date_header(c)]
    time_cols = [c for c in cols if _is_split_time_header(c)]
    if not date_cols or not time_cols:
        return None

    ref_idx = cols.index(ref_col) if ref_col and ref_col in cols else 0

    best_pair: tuple[str, str] | None = None
    best_score = 10**9
    for d in date_cols:
        for t in time_cols:
            score = abs(cols.index(d) - ref_idx) + abs(cols.index(t) - ref_idx)
            if cols.index(t) < cols.index(d):
                score += 5
            if score < best_score:
                best_score = score
                best_pair = (d, t)

    if best_pair is None:
        return None

    dcol, tcol = best_pair
    dpart = df[dcol].astype(str).str.strip()
    tpart = df[tcol].astype(str).str.strip()
    combined = dpart + " " + tpart
    return combined, frozenset({dcol, tcol})


def _weather_resolve_timestamp_series(
    df: pd.DataFrame, wind_col: str | None, rain_col: str | None
) -> pd.Series:
    ref = wind_col or rain_col

    combo = _try_combine_split_date_time(df, ref)
    if combo is not None:
        series, _ = combo
        return _series_to_datetime(series, label="Date + Time")

    _col, ts = _pick_weather_parsed_timestamp(
        df,
        candidates=_weather_timestamp_candidates(df, wind_col, rain_col),
        ref_col=ref,
    )
    return ts


def _check_weather_cadence(ts: pd.Series, *, tol_minutes: float = 1.0) -> None:
    """Allow 10- or 15-minute weather grids (common export / logger combinations)."""
    if len(ts) < 2:
        return
    med = _median_interval_minutes(ts)
    if med is None:
        return
    if (
        abs(med - WEATHER_CADENCE_MINUTES) <= tol_minutes
        or abs(med - NOISE_CADENCE_MINUTES) <= tol_minutes
    ):
        return
    raise IngestError(
        f"Unexpected weather sample cadence: median {med:.1f} min; "
        f"allowed {WEATHER_CADENCE_MINUTES} or {NOISE_CADENCE_MINUTES} minute spacing"
    )


def _check_cadence(ts: pd.Series, expected_minutes: int, *, tol_minutes: float = 1.0) -> None:
    if len(ts) < 2:
        return
    diffs = ts.sort_values().diff().dropna().dt.total_seconds() / 60.0
    median = float(diffs.median())
    if abs(median - expected_minutes) > tol_minutes:
        raise IngestError(
            f"Unexpected sample cadence: median {median:.1f} min, expected {expected_minutes} min"
        )


_NOISE_INDEX_KEYWORDS: dict[str, tuple[str, ...]] = {
    # canonical -> ordered list of keyword fragments that map to it (lower-cased)
    "db_level": ("laeq",),
    "lmax": ("lafmax", "la_max", "lamax", "lmax", "max"),
    "lmin": ("lafmin", "la_min", "lamin", "lmin", "min"),
    "la10": ("la10", "laf10", "l10"),
    "la90": ("laf90", "la90", "l90"),
}


def _classify_noise_column(name: str) -> str | None:
    """Return canonical name (db_level/lmax/lmin/la10/la90) or ``None``."""
    s = str(name).lower().replace(" ", "")
    # Check more-specific keywords first (e.g. ``lafmax`` before bare ``max``).
    for canonical, keywords in _NOISE_INDEX_KEYWORDS.items():
        for kw in keywords:
            if kw in s:
                return canonical
    return None


def parse_noise(filename: str, data: bytes) -> ParsedNoise:
    df = _read_any(filename, data)
    anchor = _noise_value_anchor_column(df)

    combo = _try_combine_split_date_time(df, anchor)
    if combo is not None:
        combo_series, skip_cols = combo
        ts = _series_to_datetime(combo_series, label="Date + Time")
        ts_skip = skip_cols
    else:
        ts_col, ts = _pick_parsed_timestamp_by_expected_cadence(
            df,
            candidates=_timestamp_like_candidates(df, anchor),
            ref_col=anchor,
            expected_minutes=NOISE_CADENCE_MINUTES,
            kind_label="Noise",
        )
        ts_skip = frozenset({ts_col})

    # Coerce every non-timestamp column to numeric so we can pick from headers.
    value_cols: list[str] = []
    for c in df.columns:
        if c in ts_skip:
            continue
        coerced = pd.to_numeric(df[c], errors="coerce")
        if coerced.notna().sum() > 0:
            df[c] = coerced
            value_cols.append(c)

    if not value_cols:
        raise IngestError("No numeric noise column found")

    canonical_to_source: dict[str, str] = {}
    for c in value_cols:
        canonical = _classify_noise_column(c)
        if canonical and canonical not in canonical_to_source:
            canonical_to_source[canonical] = c

    # Fallback: if no header matched LAeq, treat the first numeric column as LAeq.
    if "db_level" not in canonical_to_source:
        canonical_to_source["db_level"] = value_cols[0]

    out = pd.DataFrame({"ts": ts})
    for canonical in ("db_level", "lmax", "lmin", "la10", "la90"):
        src = canonical_to_source.get(canonical)
        out[canonical] = df[src].astype(float) if src else pd.NA

    out = out.dropna(subset=["ts", "db_level"]).sort_values("ts").reset_index(drop=True)
    _check_cadence(out["ts"], NOISE_CADENCE_MINUTES)
    return ParsedNoise(df=out)


def parse_weather(filename: str, data: bytes) -> ParsedWeather:
    df = _read_any(filename, data)
    df = df.dropna(how="all").reset_index(drop=True)

    wind_col = None
    rain_col = None
    for c in df.columns:
        s = str(c).lower()
        if wind_col is None and "wind" in s:
            wind_col = c
        if rain_col is None and ("rain" in s or "precip" in s):
            rain_col = c

    if wind_col is None and rain_col is None:
        raise IngestError(
            "Weather file must contain at least one 'wind' or 'rain'/'precip' column"
        )

    ts = _weather_resolve_timestamp_series(df, wind_col, rain_col)
    valid = ts.notna().to_numpy()
    if not bool(valid.all()):
        df = df.loc[valid].reset_index(drop=True)
        ts = ts.loc[valid].reset_index(drop=True)

    out = pd.DataFrame({"ts": ts})
    out["wind_speed"] = (
        pd.to_numeric(df[wind_col], errors="coerce") if wind_col is not None else pd.NA
    )
    out["rainfall"] = (
        pd.to_numeric(df[rain_col], errors="coerce") if rain_col is not None else pd.NA
    )
    out = out.sort_values("ts").dropna(subset=["ts"]).reset_index(drop=True)
    _check_weather_cadence(out["ts"])
    return ParsedWeather(df=out)
