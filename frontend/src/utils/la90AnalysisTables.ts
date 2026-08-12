import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import {
  formatLoggerTimestamp,
  isExcludedFromAnalysis,
  isNightTimeLocal,
  isWeatherDiscountInterval,
  loggerPartsFromTs,
  nightPeriodLabelDateLocal,
  rainRunDiscountFlags,
  readingExclusionReason,
} from "../components/chartTheme";

type PlotPoint = {
  ts: string;
  roundedDb: number;
  rawDb: number;
};

type PeriodLevelRow = {
  periodType: "day" | "night";
  periodLabel: string;
  periodLevel: number | null;
  samples: number;
  mean: number | null;
  median: number | null;
  modes: number[];
};

function la90Value(reading: NoiseReadingOut): number | null {
  const v = reading.la90;
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

function plotPoint(
  reading: NoiseReadingOut,
  metric: "la90" | "laeq",
): PlotPoint | null {
  const raw = metric === "laeq" ? reading.db_level : la90Value(reading);
  if (typeof raw !== "number" || Number.isNaN(raw)) return null;
  return { ts: reading.ts, rawDb: raw, roundedDb: Math.round(raw) };
}

function isStatisticalExcludedByWeather(
  weather: WeatherReadingOut | undefined,
  rainRunDiscounted: boolean,
): boolean {
  return isWeatherDiscountInterval(weather, rainRunDiscounted);
}

function meanDb(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function medianValue(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const lo = sorted[mid - 1];
  const hi = sorted[mid];
  if (lo == null || hi == null) return null;
  return (lo + hi) / 2;
}

function modeValues(values: number[]): number[] {
  if (values.length === 0) return [];
  const counts = new Map<number, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let maxCount = 0;
  for (const c of counts.values()) {
    if (c > maxCount) maxCount = c;
  }
  return [...counts.entries()]
    .filter(([, c]) => c === maxCount)
    .map(([v]) => v)
    .sort((a, b) => a - b);
}

function statisticValueText(
  values: number[],
  stat: "mean" | "median" | "mode",
): string {
  if (values.length === 0) return "N/A";
  if (stat === "mean") {
    const v = meanDb(values);
    return v == null ? "N/A" : `${Math.round(v)} dB`;
  }
  if (stat === "median") {
    const v = medianValue(values);
    return v == null ? "N/A" : `${Math.round(v)} dB`;
  }
  const modes = modeValues(values);
  if (modes.length === 0) return "N/A";
  return modes.map((m) => `${m} dB`).join(", ");
}

function formatYmdDisplay(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

function addDaysYmd(ymd: string, days: number): string {
  const [yStr, mStr, dStr] = ymd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!yStr || !mStr || !dStr || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return ymd;
  }
  const dt = new Date(y, m - 1, d + days);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function formatPeriodMean(v: number | null): string {
  return v == null ? "N/A" : `${Math.round(v)}`;
}

function formatPeriodModes(modes: number[]): string {
  if (modes.length === 0) return "N/A";
  return modes.map((m) => `${m}`).join(", ");
}

function logAverageDb(values: number[]): number | null {
  if (values.length === 0) return null;
  const linear =
    values.reduce((sum, db) => sum + 10 ** (db / 10), 0) / values.length;
  if (!Number.isFinite(linear) || linear <= 0) return null;
  return 10 * Math.log10(linear);
}

function periodLogLevel(rawValues: number[]): number | null {
  const avg = logAverageDb(rawValues);
  if (avg == null || !Number.isFinite(avg)) return null;
  return Math.round(avg);
}

function buildPeriodRow(
  periodType: "day" | "night",
  periodLabel: string,
  roundedValues: number[],
  rawValues: number[],
): PeriodLevelRow {
  return {
    periodType,
    periodLabel,
    periodLevel: periodLogLevel(rawValues),
    samples: roundedValues.length,
    mean: meanDb(roundedValues),
    median: medianValue(roundedValues),
    modes: modeValues(roundedValues),
  };
}

function buildPeriodRows(
  daytimePoints: PlotPoint[],
  nighttimePoints: PlotPoint[],
): PeriodLevelRow[] {
  const dayByDate = new Map<string, { rounded: number[]; raw: number[] }>();
  for (const p of daytimePoints) {
    const parts = loggerPartsFromTs(p.ts);
    if (!parts) continue;
    const ymd = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(
      parts.day,
    ).padStart(2, "0")}`;
    const bucket = dayByDate.get(ymd);
    if (bucket) {
      bucket.rounded.push(p.roundedDb);
      bucket.raw.push(p.rawDb);
    } else {
      dayByDate.set(ymd, { rounded: [p.roundedDb], raw: [p.rawDb] });
    }
  }

  const nightByStartDate = new Map<string, { rounded: number[]; raw: number[] }>();
  for (const p of nighttimePoints) {
    const key = nightPeriodLabelDateLocal(p.ts);
    if (!key) continue;
    const bucket = nightByStartDate.get(key);
    if (bucket) {
      bucket.rounded.push(p.roundedDb);
      bucket.raw.push(p.rawDb);
    } else {
      nightByStartDate.set(key, { rounded: [p.roundedDb], raw: [p.rawDb] });
    }
  }

  const dayRows: PeriodLevelRow[] = [...dayByDate.keys()].sort().map((ymd) => {
    const bucket = dayByDate.get(ymd) ?? { rounded: [], raw: [] };
    return buildPeriodRow(
      "day",
      `${formatYmdDisplay(ymd)} 07:00-23:00`,
      bucket.rounded,
      bucket.raw,
    );
  });

  const nightRows: PeriodLevelRow[] = [...nightByStartDate.keys()].sort().map((ymd) => {
    const bucket = nightByStartDate.get(ymd) ?? { rounded: [], raw: [] };
    const next = addDaysYmd(ymd, 1);
    return buildPeriodRow(
      "night",
      `${formatYmdDisplay(ymd)} 23:00-${formatYmdDisplay(next)} 07:00`,
      bucket.rounded,
      bucket.raw,
    );
  });

  return [...dayRows, ...nightRows];
}

function fmtOptDb(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "";
  return v.toFixed(1);
}

function fmtOptWeather(v: number | null | undefined, decimals: number): string {
  if (v == null || Number.isNaN(v)) return "";
  return v.toFixed(decimals);
}

export type La90ExclusionMode = "weatherOnly" | "full";

export type La90AnalysisTableSheets = {
  statisticalSummary: string[][];
  periodSummary: string[][];
  intervalValues: string[][];
  excludedReadings: string[][];
};

export function buildLa90AnalysisTableSheets(
  readings: NoiseReadingOut[],
  weatherAligned?: WeatherReadingOut[],
  exclusionMode: La90ExclusionMode = "full",
): La90AnalysisTableSheets {
  const aligned =
    weatherAligned &&
    weatherAligned.length === readings.length &&
    readings.length > 0;
  const rainFlags = aligned ? rainRunDiscountFlags(weatherAligned) : [];

  const eligible = readings
    .map((reading, i) => ({
      reading,
      weather: aligned ? weatherAligned[i] : undefined,
      rainRun: Boolean(rainFlags[i]),
    }))
    .filter(({ reading, weather, rainRun }) => {
      if (exclusionMode === "full" && reading.excluded) return false;
      return !isStatisticalExcludedByWeather(weather, rainRun);
    });

  const daytimeLa90Points: PlotPoint[] = [];
  const nighttimeLa90Points: PlotPoint[] = [];
  const daytimeLaeqPoints: PlotPoint[] = [];
  const nighttimeLaeqPoints: PlotPoint[] = [];
  for (const { reading } of eligible) {
    const la90Point = plotPoint(reading, "la90");
    const laeqPoint = plotPoint(reading, "laeq");
    const isNight = isNightTimeLocal(reading.ts);
    if (la90Point) {
      if (isNight) nighttimeLa90Points.push(la90Point);
      else daytimeLa90Points.push(la90Point);
    }
    if (laeqPoint) {
      if (isNight) nighttimeLaeqPoints.push(laeqPoint);
      else daytimeLaeqPoints.push(laeqPoint);
    }
  }

  const daytimeLa90Values = daytimeLa90Points.map((p) => p.roundedDb);
  const nighttimeLa90Values = nighttimeLa90Points.map((p) => p.roundedDb);
  const daytimeLaeqValues = daytimeLaeqPoints.map((p) => p.roundedDb);
  const nighttimeLaeqValues = nighttimeLaeqPoints.map((p) => p.roundedDb);

  const periodLa90Rows = buildPeriodRows(daytimeLa90Points, nighttimeLa90Points);
  const periodLaeqRows = buildPeriodRows(daytimeLaeqPoints, nighttimeLaeqPoints);

  const statisticalSummary: string[][] = [
    [
      "Period",
      "LA90 mean",
      "LA90 median",
      "LA90 mode",
      "LAeq mean",
      "LAeq median",
      "LAeq mode",
    ],
    [
      "Day",
      statisticValueText(daytimeLa90Values, "mean"),
      statisticValueText(daytimeLa90Values, "median"),
      statisticValueText(daytimeLa90Values, "mode"),
      statisticValueText(daytimeLaeqValues, "mean"),
      statisticValueText(daytimeLaeqValues, "median"),
      statisticValueText(daytimeLaeqValues, "mode"),
    ],
    [
      "Night",
      statisticValueText(nighttimeLa90Values, "mean"),
      statisticValueText(nighttimeLa90Values, "median"),
      statisticValueText(nighttimeLa90Values, "mode"),
      statisticValueText(nighttimeLaeqValues, "mean"),
      statisticValueText(nighttimeLaeqValues, "median"),
      statisticValueText(nighttimeLaeqValues, "mode"),
    ],
  ];

  const periodSummary: string[][] = [
    [
      "Period",
      "Time window",
      "LA90 period level (dB)",
      "LA90 mean (dB)",
      "LA90 median (dB)",
      "LA90 mode (dB)",
      "LAeq period level (dB)",
      "LAeq mean (dB)",
      "LAeq median (dB)",
      "LAeq mode (dB)",
    ],
    ...periodLa90Rows.map((row, idx) => {
      const laeqRow = periodLaeqRows[idx];
      return [
        row.periodType === "day" ? "Daytime (16h)" : "Night-time (8h)",
        row.periodLabel,
        row.periodLevel == null ? "N/A" : String(row.periodLevel),
        formatPeriodMean(row.mean),
        formatPeriodMean(row.median),
        formatPeriodModes(row.modes),
        laeqRow?.periodLevel == null ? "N/A" : String(laeqRow.periodLevel),
        formatPeriodMean(laeqRow?.mean ?? null),
        formatPeriodMean(laeqRow?.median ?? null),
        formatPeriodModes(laeqRow?.modes ?? []),
      ];
    }),
  ];

  const intervalValues: string[][] = [
    [
      "Period",
      "Timestamp",
      "LAeq (dB)",
      "LAeq rounded (dB)",
      "LA90 (dB)",
      "LA90 rounded (dB)",
    ],
  ];
  const daytimeIntervalRows: string[][] = [];
  const nighttimeIntervalRows: string[][] = [];
  for (const { reading } of eligible) {
    const laeqPoint = plotPoint(reading, "laeq");
    const la90Point = plotPoint(reading, "la90");
    if (!laeqPoint && !la90Point) continue;
    const row = [
      isNightTimeLocal(reading.ts) ? "Night-time" : "Daytime",
      formatLoggerTimestamp(reading.ts),
      laeqPoint ? laeqPoint.rawDb.toFixed(1) : "",
      laeqPoint ? String(laeqPoint.roundedDb) : "",
      la90Point ? la90Point.rawDb.toFixed(1) : "",
      la90Point ? String(la90Point.roundedDb) : "",
    ];
    if (row[0] === "Night-time") nighttimeIntervalRows.push(row);
    else daytimeIntervalRows.push(row);
  }
  daytimeIntervalRows.sort((a, b) => a[1]!.localeCompare(b[1]!));
  nighttimeIntervalRows.sort((a, b) => a[1]!.localeCompare(b[1]!));
  intervalValues.push(...daytimeIntervalRows, ...nighttimeIntervalRows);

  const excludedReadings: string[][] = [
    [
      "Timestamp",
      "LAeq (dB)",
      "LA90 (dB)",
      "LA10 (dB)",
      "LAFmax (dB)",
      "LAFmin (dB)",
      "Wind (m/s)",
      "Rain (mm)",
      "Reason",
    ],
  ];

  readings
    .map((reading, i) => ({
      reading,
      weather: aligned ? weatherAligned?.[i] : undefined,
      rainRun: Boolean(rainFlags[i]),
    }))
    .filter(({ reading, weather, rainRun }) =>
      isExcludedFromAnalysis(reading, weather, rainRun),
    )
    .sort((a, b) => a.reading.ts.localeCompare(b.reading.ts))
    .forEach(({ reading: r, weather: w, rainRun }) => {
      excludedReadings.push([
        formatLoggerTimestamp(r.ts),
        r.db_level.toFixed(1),
        fmtOptDb(r.la90),
        fmtOptDb(r.la10),
        fmtOptDb(r.lmax),
        fmtOptDb(r.lmin),
        fmtOptWeather(w?.wind_speed ?? null, 1),
        fmtOptWeather(w?.rainfall ?? null, 2),
        readingExclusionReason(r, w, rainRun),
      ]);
    });

  return {
    statisticalSummary,
    periodSummary,
    intervalValues,
    excludedReadings,
  };
}
