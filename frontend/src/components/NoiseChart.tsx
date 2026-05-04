import { Text } from "@mantine/core";
import Plot from "react-plotly.js";
import type { Data, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";
import {
  CHART_FONT,
  INTERNAL_LAMAX_REFERENCE_DB,
  NOISE_COLORS,
  WEATHER_DISCOUNT,
  baseLayout,
  internalLamaxNightHorizontalShapes,
  isWeatherDiscountInterval,
  plotlyConfigForExport,
} from "./chartTheme";
import { NOISE_SERIES_SPECS, type NoiseMetricFilterId } from "./noiseSeries";

interface Props {
  readings: NoiseReadingOut[];
  /** Same length/order as readings (aligned weather); enables caveat hints when hovering lines. */
  weatherAligned?: WeatherReadingOut[];
  onTogglePoint: (reading: NoiseReadingOut) => void;
  /** When omitted, card/header supplies the title (tighter top margin). */
  title?: string;
  hiddenMetrics: NoiseMetricFilterId[];
  /** Plot pixel height (default for standalone use). */
  chartHeight?: number;
  /** PNG export filename base (toolbar camera button); no extension. */
  plotExportBasename?: string;
}

function readingValue(r: NoiseReadingOut, key: keyof NoiseReadingOut): number | null {
  const v = r[key];
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

export default function NoiseChart({
  readings,
  weatherAligned,
  onTogglePoint,
  title,
  hiddenMetrics,
  chartHeight = 460,
  plotExportBasename = "noise-metrics",
}: Props) {
  const hiddenSet = new Set(hiddenMetrics);
  const { nightInternalRef } = useAnalysisChartFilters();

  const aligned =
    weatherAligned &&
    weatherAligned.length === readings.length &&
    readings.length > 0;

  const includedPairs = readings
    .map((r, i) => ({
      r,
      w: aligned ? weatherAligned[i] : undefined,
    }))
    .filter(({ r }) => !r.excluded);
  const excluded = readings.filter((r) => r.excluded);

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
      hovertemplate:
        "<b>Excluded</b>: %{y:.1f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
    });
  }

  const layout: Partial<Layout> | undefined = baseLayout();
  if (layout) {
    if (title) {
      layout.title = {
        text: title,
        font: { ...CHART_FONT, size: 15 },
        x: 0.02,
        xanchor: "left",
      };
    } else {
      layout.margin = { ...layout.margin, t: 30 };
    }

    if (nightInternalRef === "internal45" && readings.length > 0) {
      const times = readings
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
          const reading = readings.find((r) => r.id === id);
          if (reading) onTogglePoint(reading);
        }}
      />
      {aligned && (
        <Text size="xs" c="dimmed" mt="xs">
          Hover the noise traces: where wind speed exceeds{" "}
          {WEATHER_DISCOUNT.windSpeedMs} m/s or there is rainfall, the tooltip notes a
          caveat for interpreting levels.
        </Text>
      )}
    </>
  );
}
