import type { Config, Layout } from "plotly.js-dist-min";

/** Highlight colour when wind &gt; 5 m/s or rain &gt; 0 (intervals often discounted). */
export const WEATHER_DISCOUNT = {
  windSpeedMs: 5,
  markerFill: "#5EEAD4",
  markerLine: "#0f766e",
  rowHighlight: "rgba(45, 212, 191, 0.35)",
} as const;

export type WeatherDiscountSlice = {
  wind_speed: number | null;
  rainfall: number | null;
};

/** True when meteorology suggests discounting that noise interval. */
export function isWeatherDiscountInterval(
  w: WeatherDiscountSlice | undefined | null,
): boolean {
  if (!w) return false;
  const windy =
    w.wind_speed != null && !Number.isNaN(w.wind_speed) && w.wind_speed > WEATHER_DISCOUNT.windSpeedMs;
  const rainy =
    w.rainfall != null && !Number.isNaN(w.rainfall) && w.rainfall > 0;
  return windy || rainy;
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
 * Night-time window aligned with daily summaries: local clock in [23:00, 07:00)
 * (same as backend `analysis.py` daytime/night split).
 */
export function isNightTimeLocal(ts: string): boolean {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return false;
  const secs = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const sevenAm = 7 * 3600;
  const elevenPm = 23 * 3600;
  return secs >= elevenPm || secs < sevenAm;
}

/**
 * Calendar date (YYYY-MM-DD) labelling the night period that contains `ts`.
 * Matches backend `daily_period_stats`: night is [that date 23:00, next date 07:00) local.
 * Only meaningful when {@link isNightTimeLocal} is true.
 */
export function nightPeriodLabelDateLocal(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const y = d.getFullYear();
  const mo = d.getMonth();
  const day = d.getDate();
  const secs = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const sevenAm = 7 * 3600;
  const label = new Date(y, mo, day);
  if (secs < sevenAm) {
    label.setDate(label.getDate() - 1);
  }
  return `${label.getFullYear()}-${pad(label.getMonth() + 1)}-${pad(label.getDate())}`;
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
 * `[minMs, maxMs]`, as epoch milliseconds (used for horizontal reference lines).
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
    const nightEnd = new Date(y, mo, d + 1, 7, 0, 0, 0).getTime();
    const segStart = Math.max(nightStart, minMs);
    const segEnd = Math.min(nightEnd, maxMs);
    if (segStart < segEnd) out.push([segStart, segEnd]);
    dayCursor.setDate(dayCursor.getDate() + 1);
  }
  return out;
}

/** Internal LAmax criterion horizontal reference (graphs 1–2 night segments, graph 4). */
export const INTERNAL_LAMAX_REFERENCE_LINE = {
  color: "#0f172a",
  width: 5,
  haloColor: "rgba(15, 23, 42, 0.2)",
  haloWidth: 12,
} as const;

/** Horizontal segments at `refDb` over each night window spanning the data extent. */
export function internalLamaxNightHorizontalShapes(
  minMs: number,
  maxMs: number,
  refDb: number = INTERNAL_LAMAX_REFERENCE_DB,
): NonNullable<Layout["shapes"]> {
  return enumerateNightRangesMsLocal(minMs, maxMs).flatMap(([x0, x1]) => {
    const x0s = new Date(x0).toISOString();
    const x1s = new Date(x1).toISOString();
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
  laeq: "#1f78b4", // blue dot - LAeq
  lmax: "#f5b301", // amber/yellow triangle - LAFmax
  lmin: "#7fbf7b", // soft green - LAFmin (optional)
  la10: "#9b59b6", // purple - LA10 (optional)
  la90: "#9e1b32", // dark red - LAF90
  excluded: "#9ca3af",
  rain: "#1d4ed8", // bright blue - rainfall (×)
  wind: "#40E0D0", // turquoise — wind speed markers (graph 2 right axis; graph 3)
};

export const CHART_FONT = {
  family:
    "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  size: 12,
  color: "#0f172a",
};

/** Plot surface & grid — slightly softer than flat white for contrast and export readability. */
export const CHART_SURFACE = {
  paperBg: "#ffffff",
  plotBg: "#f8fafc",
  gridMajor: "#e2e8f0",
  gridMinor: "rgba(148, 163, 184, 0.35)",
  axisLine: "#64748b",
} as const;

/** X-axis tick interval for noise charts: every 12 hours (Plotly date axes use ms). */
export const NOISE_CHART_X_DTICK_MS = 12 * 60 * 60 * 1000;

/** One hour (Plotly `xaxis.dtick` on date axes). */
export const NOISE_CHART_X_HOURLY_DTICK_MS = 60 * 60 * 1000;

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
      bordercolor: "#94a3b8",
      font: { ...CHART_FONT, size: 12 },
      align: "left",
    },
    legend: {
      orientation: "h",
      y: -0.26,
      yanchor: "top",
      x: 0.5,
      xanchor: "center",
      bgcolor: "rgba(248, 250, 252, 0.96)",
      bordercolor: "#e2e8f0",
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
