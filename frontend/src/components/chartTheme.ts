import type { Config, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut } from "../types/api";

/**
 * MCL Consulting brand palette (logo orb teal + darker arched text).
 * Use for all Plotly charts so series stay distinguishable but on-brand.
 */
export const MCL_BRAND = {
  teal: "#1DA8BC",
  tealLight: "#6DD0E0",
  tealDark: "#0A7889",
  tealDeep: "#055A67",
  accentGold: "#C4932A",
  accentSage: "#3BA896",
  accentSteel: "#2D6F87",
  accentRose: "#A8485F",
  neutralMuted: "#94a3b8",
  surfaceTint: "#f3fafb",
  gridMajor: "#d4e8ec",
  gridMinor: "rgba(10, 120, 137, 0.14)",
  axisLine: "#4a8a96",
  strokeSubtle: "rgba(5, 90, 103, 0.42)",
  highlightGold: "rgba(196, 147, 42, 0.16)",
  highlightTeal: "rgba(29, 168, 188, 0.14)",
  rowHighlight: "rgba(29, 168, 188, 0.28)",
} as const;

/** Intervals omitted from analysis when wind ≥ windSpeedMs, or rainfall > rainfallMm
 * in a contiguous run of at least {@link WEATHER_DISCOUNT.minConcurrentRainIntervals}
 * aligned intervals. */
export const WEATHER_DISCOUNT = {
  windSpeedMs: 5,
  /** Wet threshold: omit only when rainfall is strictly greater than this (mm). */
  rainfallMm: 0,
  /** Isolated wet intervals stay in; runs of this length or longer are omitted. */
  minConcurrentRainIntervals: 2,
  markerFill: MCL_BRAND.tealLight,
  markerLine: MCL_BRAND.tealDark,
  rowHighlight: MCL_BRAND.rowHighlight,
} as const;

export type WeatherDiscountSlice = {
  wind_speed: number | null;
  rainfall: number | null;
};

function isWindyWeather(w: WeatherDiscountSlice | undefined | null): boolean {
  return (
    w != null &&
    w.wind_speed != null &&
    !Number.isNaN(w.wind_speed) &&
    w.wind_speed >= WEATHER_DISCOUNT.windSpeedMs
  );
}

function isWetRainfall(w: WeatherDiscountSlice | undefined | null): boolean {
  return (
    w != null &&
    w.rainfall != null &&
    !Number.isNaN(w.rainfall) &&
    w.rainfall > WEATHER_DISCOUNT.rainfallMm
  );
}

/**
 * True for each aligned interval whose rainfall is in a contiguous wet run of
 * length ≥ {@link WEATHER_DISCOUNT.minConcurrentRainIntervals}.
 */
export function rainRunDiscountFlags(
  weatherAligned: Array<WeatherDiscountSlice | null | undefined> | undefined,
): boolean[] {
  if (!weatherAligned?.length) return [];
  const wet = weatherAligned.map((w) => isWetRainfall(w));
  const flags = wet.map(() => false);
  const minRun = WEATHER_DISCOUNT.minConcurrentRainIntervals;
  let i = 0;
  while (i < wet.length) {
    if (!wet[i]) {
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < wet.length && wet[j]) j += 1;
    if (j - i >= minRun) {
      for (let k = i; k < j; k++) flags[k] = true;
    }
    i = j;
  }
  return flags;
}

/** Wind and rain-run discount flags, parallel to aligned weather. */
export function weatherDiscountFlags(
  weatherAligned: Array<WeatherDiscountSlice | null | undefined> | undefined,
): boolean[] {
  if (!weatherAligned?.length) return [];
  const rainFlags = rainRunDiscountFlags(weatherAligned);
  return weatherAligned.map((w, i) => isWindyWeather(w) || Boolean(rainFlags[i]));
}

/** True when meteorology suggests discounting that noise interval (needs rain-run flag). */
export function isWeatherDiscountInterval(
  w: WeatherDiscountSlice | undefined | null,
  rainRunDiscounted = false,
): boolean {
  if (!w) return false;
  return isWindyWeather(w) || rainRunDiscounted;
}

/** True when a reading is left out of analysis (manual exclusion or wind/rain rule). */
export function isExcludedFromAnalysis(
  reading: { excluded: boolean },
  weather: WeatherDiscountSlice | undefined | null,
  rainRunDiscounted = false,
): boolean {
  return reading.excluded || isWeatherDiscountInterval(weather, rainRunDiscounted);
}

/** Status label for readings tables and exports. */
export function readingAnalysisStatusLabel(
  reading: { excluded: boolean },
  weather: WeatherDiscountSlice | undefined | null,
  rainRunDiscounted = false,
): "Excluded" | "Included" {
  return isExcludedFromAnalysis(reading, weather, rainRunDiscounted)
    ? "Excluded"
    : "Included";
}

/** Why a reading is excluded, when applicable. */
export function readingExclusionReason(
  reading: { excluded: boolean },
  weather: WeatherDiscountSlice | undefined | null,
  rainRunDiscounted = false,
): string {
  if (reading.excluded) return "Manual";
  if (!weather || !isWeatherDiscountInterval(weather, rainRunDiscounted)) return "";
  const windy = isWindyWeather(weather);
  const rainy = rainRunDiscounted;
  if (windy && rainy) return "Wind and rain";
  if (windy) return `Wind ≥ ${WEATHER_DISCOUNT.windSpeedMs} m/s`;
  if (rainy) {
    return `Rain > ${WEATHER_DISCOUNT.rainfallMm} mm (${WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive)`;
  }
  return "";
}

/** Weather intervals where rainfall should be plotted (zeros omitted on graphs 2–3). */
export function filterPositiveRainIntervals<T extends WeatherDiscountSlice>(
  rows: T[],
): T[] {
  return rows.filter(
    (row) =>
      row.rainfall != null &&
      !Number.isNaN(row.rainfall) &&
      row.rainfall > 0,
  );
}

/**
 * Logger timestamps are used exactly as stored (wall clock in the file/API string).
 * No UTC conversion, locale formatting, or timezone-offset correction is applied.
 */
export type LoggerTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

/** @deprecated Use {@link LoggerTimeParts} */
export type InstrumentLocalParts = LoggerTimeParts;

const LOGGER_TS_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;

function padLogger2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** Parse YYYY-MM-DD HH:mm:ss from the string only (ignore any `Z` / offset suffix). */
export function loggerPartsFromTs(ts: string): LoggerTimeParts | null {
  const head = ts.trim().slice(0, 19);
  const m = LOGGER_TS_RE.exec(head);
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
    second: Number(m[6] ?? "0"),
  };
}

/** @deprecated Use {@link loggerPartsFromTs} */
export const instrumentLocalPartsFromTs = loggerPartsFromTs;

export function loggerIsoFromParts(p: LoggerTimeParts): string {
  return `${p.year}-${padLogger2(p.month)}-${padLogger2(p.day)}T${padLogger2(p.hour)}:${padLogger2(p.minute)}:${padLogger2(p.second)}`;
}

/** Plotly-safe local ISO (no `Z`) built from the logger clock face in `ts`. */
export function loggerIsoFromTs(ts: string): string | null {
  const p = loggerPartsFromTs(ts);
  return p ? loggerIsoFromParts(p) : null;
}

/** Display the logger clock face (DD/MM/YYYY HH:mm:ss) with no locale/TZ shift. */
export function formatLoggerTimestamp(ts: string): string {
  const p = loggerPartsFromTs(ts);
  if (!p) return ts;
  return `${padLogger2(p.day)}/${padLogger2(p.month)}/${p.year} ${padLogger2(p.hour)}:${padLogger2(p.minute)}:${padLogger2(p.second)}`;
}

/** Epoch ms for chart math — only from the logger ISO above, never from `Date.parse(ts)`. */
export function loggerMsFromIso(iso: string): number {
  return new Date(iso).getTime();
}

export function loggerMsFromTs(ts: string): number {
  const iso = loggerIsoFromTs(ts);
  return iso ? loggerMsFromIso(iso) : NaN;
}

/** @deprecated Use {@link loggerMsFromTs} */
export const instrumentLocalMsFromTs = loggerMsFromTs;

/** Inverse of {@link loggerMsFromIso} for shape endpoints (no `toISOString`). */
export function loggerIsoFromMs(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${padLogger2(d.getMonth() + 1)}-${padLogger2(d.getDate())}T${padLogger2(d.getHours())}:${padLogger2(d.getMinutes())}:${padLogger2(d.getSeconds())}`;
}

function secsSinceMidnightFromParts(p: LoggerTimeParts): number {
  return p.hour * 3600 + p.minute * 60 + p.second;
}

/**
 * Night-time window aligned with daily summaries: evening [23:00, 24:00), morning
 * [00:00, 07:00) — **07:00:00** is daytime (half-open at seven o’clock). Same rules
 * as backend `analysis.py`.
 */
export function isNightTimeLocal(ts: string): boolean {
  const p = loggerPartsFromTs(ts);
  if (!p) return false;
  const secs = secsSinceMidnightFromParts(p);
  const elevenPm = 23 * 3600;
  const sevenAm = 7 * 3600;
  return secs >= elevenPm || secs < sevenAm;
}

/**
 * Calendar date (YYYY-MM-DD) labelling the night period that contains `ts`.
 * Matches backend `daily_period_stats`: morning night ends strictly before 07:00:00.
 * Only meaningful when {@link isNightTimeLocal} is true.
 */
export function nightPeriodLabelDateLocal(ts: string): string {
  const p = loggerPartsFromTs(ts);
  if (!p) return "";
  const sevenAm = 7 * 3600;
  const label = new Date(p.year, p.month - 1, p.day);
  if (secsSinceMidnightFromParts(p) < sevenAm) {
    label.setDate(label.getDate() - 1);
  }
  return `${label.getFullYear()}-${padLogger2(label.getMonth() + 1)}-${padLogger2(label.getDate())}`;
}

/** Internal ambient LAmax criterion (dB); optional overlay on charts when selected. */
export const INTERNAL_LAMAX_REFERENCE_DB = 45;

export const NIGHT_INTERNAL_REF_GRAPH_OPTIONS = [
  {
    value: "internal45",
    label: `Include internal LAmax ${INTERNAL_LAMAX_REFERENCE_DB} dB`,
  },
  { value: "none", label: "No internal reference" },
] as const;

export type NightInternalRefGraphValue =
  (typeof NIGHT_INTERNAL_REF_GRAPH_OPTIONS)[number]["value"];

/**
 * Statutory night intervals [23:00 local, 07:00 next calendar day) clipped to
 * `[minMs, maxMs]`, as epoch milliseconds (horizontal reference lines on LAmax charts).
 */
export function enumerateNightRangesMsLocal(
  minMs: number,
  maxMs: number,
): Array<[number, number]> {
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs) || minMs >= maxMs) {
    return [];
  }
  const out: Array<[number, number]> = [];
  const dayCursor = new Date(minMs);
  dayCursor.setHours(0, 0, 0, 0);
  const endGuard = maxMs + 24 * 60 * 60 * 1000;
  while (dayCursor.getTime() <= endGuard) {
    const y = dayCursor.getFullYear();
    const mo = dayCursor.getMonth();
    const d = dayCursor.getDate();
    const nightStart = new Date(y, mo, d, 23, 0, 0, 0).getTime();
    const nightMorningEnd = new Date(y, mo, d + 1, 7, 0, 0, 0).getTime();
    const segStart = Math.max(nightStart, minMs);
    const segEnd = Math.min(nightMorningEnd, maxMs);
    if (segStart < segEnd) out.push([segStart, segEnd]);
    dayCursor.setDate(dayCursor.getDate() + 1);
  }
  return out;
}

/** Internal LAmax criterion horizontal reference (graphs 1–2 night segments, graph 4). */
export const INTERNAL_LAMAX_REFERENCE_LINE = {
  color: MCL_BRAND.tealDeep,
  width: 5,
  haloColor: "rgba(5, 90, 103, 0.22)",
  haloWidth: 12,
} as const;

/** Horizontal segments at `refDb` over each night window spanning the data extent. */
export function internalLamaxNightHorizontalShapes(
  minMs: number,
  maxMs: number,
  refDb: number = INTERNAL_LAMAX_REFERENCE_DB,
): NonNullable<Layout["shapes"]> {
  return enumerateNightRangesMsLocal(minMs, maxMs).flatMap(([x0, x1]) => {
    const x0s = loggerIsoFromMs(x0);
    const x1s = loggerIsoFromMs(x1);
    return [
      {
        type: "line",
        xref: "x",
        yref: "y",
        x0: x0s,
        x1: x1s,
        y0: refDb,
        y1: refDb,
        line: {
          color: INTERNAL_LAMAX_REFERENCE_LINE.haloColor,
          width: INTERNAL_LAMAX_REFERENCE_LINE.haloWidth,
        },
        layer: "below",
      },
      {
        type: "line",
        xref: "x",
        yref: "y",
        x0: x0s,
        x1: x1s,
        y0: refDb,
        y1: refDb,
        line: {
          color: INTERNAL_LAMAX_REFERENCE_LINE.color,
          width: INTERNAL_LAMAX_REFERENCE_LINE.width,
        },
        layer: "below",
      },
    ];
  });
}

export const NOISE_COLORS = {
  laeq: MCL_BRAND.teal,
  la90: MCL_BRAND.accentRose,
  la10: MCL_BRAND.accentSteel,
  lmax: MCL_BRAND.accentGold,
  lmin: MCL_BRAND.accentSage,
  excluded: MCL_BRAND.neutralMuted,
  rain: MCL_BRAND.tealDark,
  wind: MCL_BRAND.tealLight,
} as const;

/** Measured night LAmax bar fill (logo highlight teal). */
export const NIGHT_LAMAX_MEASURED_BAR_FILL = MCL_BRAND.teal;

export const CHART_FONT = {
  family:
    "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  size: 12,
  color: MCL_BRAND.tealDeep,
};

/** Plot surface & grid — white with a light teal tint matching MCL branding. */
export const CHART_SURFACE = {
  paperBg: "#ffffff",
  plotBg: MCL_BRAND.surfaceTint,
  gridMajor: MCL_BRAND.gridMajor,
  gridMinor: MCL_BRAND.gridMinor,
  axisLine: MCL_BRAND.axisLine,
} as const;

/** X-axis tick interval for noise charts: every 12 hours (Plotly date axes use ms). */
export const NOISE_CHART_X_DTICK_MS = 12 * 60 * 60 * 1000;

/** One hour (Plotly `xaxis.dtick` on date axes). */
export const NOISE_CHART_X_HOURLY_DTICK_MS = 60 * 60 * 1000;

/** Default lower bound for noise level (dB) y-axes on graphs 1–2. */
export const NOISE_Y_AXIS_FLOOR_DB = 20;

/** Headroom above peak measured level for noise level (dB) y-axes on graphs 1–2. */
export const NOISE_Y_AXIS_HEADROOM_DB = 5;

const MEASURED_DB_KEYS = [
  "db_level",
  "lmax",
  "lmin",
  "la10",
  "la90",
] as const satisfies readonly (keyof NoiseReadingOut)[];

function measuredDbValue(
  reading: NoiseReadingOut,
  key: (typeof MEASURED_DB_KEYS)[number],
): number | null {
  const v = reading[key];
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

/** Peak dB across every measured level (all intervals, all metrics). */
export function peakMeasuredDb(readings: NoiseReadingOut[]): number | null {
  let peak: number | null = null;
  for (const reading of readings) {
    for (const key of MEASURED_DB_KEYS) {
      const y = measuredDbValue(reading, key);
      if (y === null) continue;
      peak = peak === null ? y : Math.max(peak, y);
    }
  }
  return peak;
}

/** Set primary y-axis to [floor, peak measured + headroom] on noise charts. */
export function applyMeasuredNoiseYAxisRange(
  layout: Partial<Layout>,
  readings: NoiseReadingOut[],
): void {
  const peak = peakMeasuredDb(readings);
  if (peak === null) return;
  if (
    !layout.yaxis ||
    typeof layout.yaxis !== "object" ||
    Array.isArray(layout.yaxis)
  ) {
    return;
  }
  const yMin =
    Array.isArray(layout.yaxis.range) && layout.yaxis.range.length >= 1
      ? Number(layout.yaxis.range[0])
      : NOISE_Y_AXIS_FLOOR_DB;
  layout.yaxis = {
    ...layout.yaxis,
    range: [yMin, peak + NOISE_Y_AXIS_HEADROOM_DB],
    autorange: false,
  };
}

/** Common layout pieces for a "corporate" looking Plotly chart. */
export function baseLayout(): Partial<Layout> {
  return {
    paper_bgcolor: CHART_SURFACE.paperBg,
    plot_bgcolor: CHART_SURFACE.plotBg,
    font: CHART_FONT,
    margin: { t: 52, r: 72, b: 108, l: 74 },
    hovermode: "closest",
    hoverdistance: 28,
    hoverlabel: {
      bgcolor: "rgba(255, 255, 255, 0.98)",
      bordercolor: MCL_BRAND.tealDark,
      font: { ...CHART_FONT, size: 12 },
      align: "left",
    },
    legend: {
      orientation: "h",
      y: -0.26,
      yanchor: "top",
      x: 0.5,
      xanchor: "center",
      bgcolor: "rgba(243, 250, 251, 0.96)",
      bordercolor: MCL_BRAND.gridMajor,
      borderwidth: 1,
      font: { ...CHART_FONT, size: 11 },
      traceorder: "normal",
      itemsizing: "constant",
      itemwidth: 30,
      tracegroupgap: 6,
    },
    xaxis: {
      type: "date",
      title: { text: "Date / Time", font: { ...CHART_FONT, size: 13 } },
      showgrid: true,
      gridcolor: CHART_SURFACE.gridMajor,
      gridwidth: 1,
      minor: {
        dtick: 6 * 60 * 60 * 1000,
        showgrid: true,
        gridcolor: CHART_SURFACE.gridMinor,
        gridwidth: 1,
      },
      zeroline: false,
      ticks: "outside",
      tickfont: { ...CHART_FONT, size: 11 },
      linecolor: CHART_SURFACE.axisLine,
      mirror: true,
      automargin: true,
      dtick: NOISE_CHART_X_DTICK_MS,
      tickformat: "%H:%M\n%d/%m/%Y",
      tickangle: 0,
    },
    yaxis: {
      title: {
        text: "Sound pressure level (dB re 2\u00d710\u207b\u2075 Pa)",
        font: { ...CHART_FONT, size: 13 },
      },
      range: [20, 90],
      dtick: 10,
      showgrid: true,
      gridcolor: CHART_SURFACE.gridMajor,
      minor: {
        dtick: 5,
        showgrid: true,
        gridcolor: CHART_SURFACE.gridMinor,
        gridwidth: 1,
      },
      zeroline: false,
      linecolor: CHART_SURFACE.axisLine,
      mirror: true,
      ticks: "outside",
      tickfont: { ...CHART_FONT, size: 11 },
    },
  };
}

export const PLOT_CONFIG: Partial<Config> = {
  responsive: true,
  displaylogo: false,
  /** Always show toolbar so "download plot" (camera) is available on every chart. */
  displayModeBar: true,
  doubleClick: "reset",
  modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
  toImageButtonOptions: {
    format: "png",
    filename: "noise_chart",
    height: 800,
    width: 1400,
    scale: 2,
  },
};

function safePlotExportBasename(name: string): string {
  const s = name.trim().replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "_");
  return s.slice(0, 80) || "chart";
}

/** Plotly config with toolbar + PNG download basename (no extension). */
export function plotlyConfigForExport(basename: string): Partial<Config> {
  const base = safePlotExportBasename(basename);
  return {
    ...PLOT_CONFIG,
    toImageButtonOptions: {
      ...PLOT_CONFIG.toImageButtonOptions,
      filename: base,
    },
  };
}
