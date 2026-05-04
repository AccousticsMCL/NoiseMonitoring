import { Text } from "@mantine/core";
import Plot from "react-plotly.js";
import type { Data, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";
import {
  CHART_FONT,
  CHART_SURFACE,
  INTERNAL_LAMAX_REFERENCE_DB,
  NOISE_COLORS,
  WEATHER_DISCOUNT,
  baseLayout,
  filterPositiveRainIntervals,
  internalLamaxNightHorizontalShapes,
  isWeatherDiscountInterval,
  plotlyConfigForExport,
} from "./chartTheme";
import { NOISE_SERIES_SPECS, type NoiseMetricFilterId } from "./noiseSeries";

interface Props {
  noise: NoiseReadingOut[];
  weather: WeatherReadingOut[];
  onTogglePoint: (reading: NoiseReadingOut) => void;
  /** When omitted, card/header supplies the title (tighter top margin). */
  title?: string;
  hiddenMetrics: NoiseMetricFilterId[];
  chartHeight?: number;
  /** PNG export filename base (toolbar camera button); no extension. */
  plotExportBasename?: string;
}

function readingValue(r: NoiseReadingOut, key: keyof NoiseReadingOut): number | null {
  const v = r[key];
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

export default function NoiseWeatherChart({
  noise,
  weather,
  onTogglePoint,
  title,
  hiddenMetrics,
  chartHeight = 480,
  plotExportBasename = "noise-weather",
}: Props) {
  const hiddenSet = new Set(hiddenMetrics);
  const { nightInternalRef } = useAnalysisChartFilters();

  const includedPairs = noise
    .map((r, i) => ({ r, w: weather[i] }))
    .filter(({ r }) => !r.excluded);
  const excluded = noise.filter((r) => r.excluded);

  const traces: Data[] = NOISE_SERIES_SPECS.filter(
    (series) => !hiddenSet.has(series.filterId),
  ).flatMap((series): Data[] => {
    type Pt = { x: string; y: number; customdata: string; adverse: boolean };
    const pts: Pt[] = [];
    for (const { r, w } of includedPairs) {
      const y = readingValue(r, series.key);
      if (y === null) continue;
      pts.push({
        x: r.ts,
        y,
        customdata: r.id,
        adverse: isWeatherDiscountInterval(w),
      });
    }
    if (pts.length === 0) return [];
    return [
      {
        type: "scatter",
        mode: "lines",
        name: series.plotLabel,
        x: pts.map((p) => p.x),
        y: pts.map((p) => p.y),
        customdata: pts.map((p) => p.customdata),
        yaxis: "y",
        connectgaps: false,
        line: {
          color: series.color,
          width: 2.5,
          shape: "linear",
        },
        hovertemplate: pts.map((p) =>
          p.adverse
            ? `<b>${series.plotLabel}</b>: %{y:.1f} dB<br>%{x|%d/%m/%Y %H:%M}<br><i>Wind/rain caveat</i><extra></extra>`
            : `<b>${series.plotLabel}</b>: %{y:.1f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>`,
        ),
      },
    ];
  });

  if (excluded.length > 0) {
    traces.push({
      type: "scatter",
      mode: "markers",
      name: "Excluded",
      x: excluded.map((r) => r.ts),
      y: excluded.map((r) => r.db_level),
      customdata: excluded.map((r) => r.id),
      marker: {
        size: 7,
        symbol: "x",
        color: NOISE_COLORS.excluded,
        line: { width: 1.2, color: NOISE_COLORS.excluded },
      },
      opacity: 0.85,
      yaxis: "y",
      hovertemplate:
        "<b>Excluded</b>: %{y:.1f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
    });
  }

  const windY = weather.map((w) => {
    const v = w.wind_speed;
    if (v == null || Number.isNaN(v) || v === 0) return null;
    return v;
  });
  const windHigh = weather.map((w) => {
    const v = w.wind_speed;
    return (
      v != null &&
      !Number.isNaN(v) &&
      v !== 0 &&
      v > WEATHER_DISCOUNT.windSpeedMs
    );
  });

  const rainPlotRows = filterPositiveRainIntervals(weather);

  traces.push({
    type: "scatter",
    mode: "markers",
    name: "Wind speed",
    x: weather.map((w) => w.ts),
    y: windY,
    marker: {
      size: 6,
      color: windHigh.map((hi) =>
        hi ? WEATHER_DISCOUNT.markerFill : NOISE_COLORS.wind,
      ),
      symbol: "circle",
      line: {
        width: windHigh.map((hi) => (hi ? 2 : 0)),
        color: windHigh.map((hi) =>
          hi ? WEATHER_DISCOUNT.markerLine : NOISE_COLORS.wind,
        ),
      },
    },
    yaxis: "y2",
    hovertemplate:
      "<b>Wind</b>: %{y:.1f} m/s<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
  });
  if (rainPlotRows.length > 0) {
    traces.push({
      type: "scatter",
      mode: "markers",
      name: "Rainfall",
      x: rainPlotRows.map((w) => w.ts),
      y: rainPlotRows.map((w) => w.rainfall),
      marker: {
        size: 8,
        symbol: "x",
        color: rainPlotRows.map(() => NOISE_COLORS.rain),
        line: {
          width: rainPlotRows.map(() => 1.6),
          color: rainPlotRows.map(() => NOISE_COLORS.rain),
        },
      },
      yaxis: "y2",
      hovertemplate:
        "<b>Rain</b>: %{y:.2f} mm<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
    });
  }

  const layout: Partial<Layout> = baseLayout();
  if (title) {
    layout.title = {
      text: title,
      font: { ...CHART_FONT, size: 15 },
      x: 0.02,
      xanchor: "left",
    };
  }
  const windNums = weather
    .map((w) => w.wind_speed)
    .filter((v): v is number => v != null && !Number.isNaN(v) && v > 0);
  const rainNums = rainPlotRows.map((w) => w.rainfall as number);
  const peak = Math.max(
    WEATHER_DISCOUNT.windSpeedMs + 0.5,
    windNums.length ? Math.max(...windNums) : 0,
    rainNums.length ? Math.max(...rainNums) : 0,
    4,
  );
  const y2Hi = Math.ceil(peak * 1.12 * 10) / 10;

  layout.yaxis2 = {
    title: {
      text: "Wind speed (m/s) / Rainfall (mm)",
      font: { ...CHART_FONT, size: 13 },
    },
    overlaying: "y",
    side: "right",
    range: [0, y2Hi],
    dtick: y2Hi <= 8 ? 0.5 : y2Hi <= 16 ? 1 : 2,
    showgrid: false,
    zeroline: false,
    linecolor: CHART_SURFACE.axisLine,
    ticks: "outside",
    tickfont: { ...CHART_FONT, size: 11 },
  };
  layout.margin = {
    ...(layout.margin ?? {}),
    t: title ? 52 : 32,
    r: 82,
    b: 108,
    l: 74,
  };

  if (nightInternalRef === "internal45" && noise.length > 0) {
    const times = noise
      .map((r) => new Date(r.ts).getTime())
      .filter((t) => !Number.isNaN(t));
    if (times.length > 0) {
      const minMs = Math.min(...times);
      const maxMs = Math.max(...times);
      const yaxisRange =
        layout.yaxis &&
        typeof layout.yaxis === "object" &&
        !Array.isArray(layout.yaxis) &&
        Array.isArray(layout.yaxis.range) &&
        layout.yaxis.range.length >= 2
          ? (layout.yaxis.range as [number, number])
          : ([20, 90] as [number, number]);
      const yLo = Number(yaxisRange[0]);
      const yHi = Number(yaxisRange[1]);
      if (
        INTERNAL_LAMAX_REFERENCE_DB >= yLo &&
        INTERNAL_LAMAX_REFERENCE_DB <= yHi
      ) {
        layout.shapes = internalLamaxNightHorizontalShapes(minMs, maxMs);
      }
    }
  }

  return (
    <>
      <Plot
        data={traces}
        layout={layout}
        config={plotlyConfigForExport(plotExportBasename)}
        style={{ width: "100%", height: chartHeight }}
        useResizeHandler
        onClick={(ev) => {
          const pt = ev.points?.[0];
          if (!pt) return;
          const id = pt.customdata as string | undefined;
          if (!id) return;
          const reading = noise.find((r) => r.id === id);
          if (reading) onTogglePoint(reading);
        }}
      />
      <Text size="xs" c="dimmed" mt="xs">
        Wind speed dots omit calm periods (0 m/s). Wind speed is turquoise (lighter turquoise above{" "}
        {WEATHER_DISCOUNT.windSpeedMs} m/s). Rainfall is shown as blue crosses only when
        rainfall is greater than zero. Hover noise lines for wind/rain caveats on sound
        levels.
      </Text>
    </>
  );
}
