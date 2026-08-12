import { Text } from "@mantine/core";
import { Plot } from "../plotly";
import type { Data, Layout } from "plotly.js-dist-min";
import type { WeatherReadingOut } from "../types/api";
import {
  CHART_FONT,
  CHART_SURFACE,
  NOISE_COLORS,
  WEATHER_DISCOUNT,
  baseLayout,
  filterPositiveRainIntervals,
  plotlyConfigForExport,
} from "./chartTheme";

interface Props {
  weather: WeatherReadingOut[];
  chartHeight?: number;
  /** PNG export filename base (toolbar camera button); no extension. */
  plotExportBasename?: string;
}

export default function WindRainChart({
  weather,
  chartHeight = 420,
  plotExportBasename = "wind-rain",
}: Props) {
  if (weather.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No meteorological data for this location.
      </Text>
    );
  }

  const windHigh = weather.map(
    (w) =>
      w.wind_speed != null &&
      !Number.isNaN(w.wind_speed) &&
      w.wind_speed != null &&
      !Number.isNaN(w.wind_speed) &&
      w.wind_speed >= WEATHER_DISCOUNT.windSpeedMs,
  );

  const rainPlotRows = filterPositiveRainIntervals(weather);

  const traces: Data[] = [
    {
      type: "scatter",
      mode: "markers",
      name: "Wind speed",
      x: weather.map((w) => w.ts),
      y: weather.map((w) => w.wind_speed),
      yaxis: "y",
      marker: {
        size: 7,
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
      hovertemplate:
        "<b>Wind</b>: %{y:.1f} m/s<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
    },
  ];

  if (rainPlotRows.length > 0) {
    traces.push({
      type: "scatter",
      mode: "markers",
      name: "Rainfall",
      x: rainPlotRows.map((w) => w.ts),
      y: rainPlotRows.map((w) => w.rainfall),
      yaxis: "y2",
      marker: {
        size: 8,
        symbol: "triangle-down",
        color: rainPlotRows.map(() => NOISE_COLORS.rain),
        line: {
          width: rainPlotRows.map(() => 1.6),
          color: rainPlotRows.map(() => NOISE_COLORS.rain),
        },
      },
      hovertemplate:
        "<b>Rain</b>: %{y:.2f} mm<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
    });
  }

  const windNums = weather
    .map((w) => w.wind_speed)
    .filter((v): v is number => v != null && !Number.isNaN(v));
  const rainNums = rainPlotRows.map((w) => w.rainfall as number);

  const windPeak = Math.max(
    WEATHER_DISCOUNT.windSpeedMs + 0.5,
    windNums.length ? Math.max(...windNums) : 0,
    4,
  );
  const windHi = Math.ceil(windPeak * 1.12 * 10) / 10;

  const rainPeak = Math.max(
    rainNums.length ? Math.max(...rainNums) : 0,
    0.5,
  );
  const rainHi = Math.ceil(rainPeak * 1.12 * 10) / 10;

  const shell = baseLayout() as Partial<Layout>;
  const { yaxis: _soundY, title: _ti, ...shellRest } = shell;

  const layout: Partial<Layout> = {
    ...shellRest,
    margin: { t: 30, r: 85, b: 92, l: 74 },
    legend: shell.legend ? { ...shell.legend, y: -0.2 } : undefined,
    xaxis: shell.xaxis,
    yaxis: {
      title: {
        text: "Wind speed (m/s)",
        font: { ...CHART_FONT, size: 13 },
      },
      range: [0, windHi],
      dtick: windHi <= 8 ? 0.5 : windHi <= 16 ? 1 : 2,
      side: "left",
      anchor: "x",
      showgrid: true,
      gridcolor: CHART_SURFACE.gridMajor,
      zeroline: false,
      linecolor: CHART_SURFACE.axisLine,
      mirror: true,
      ticks: "outside",
      tickfont: { ...CHART_FONT, size: 11 },
    },
    yaxis2: {
      title: {
        text: "Rainfall (mm)",
        font: { ...CHART_FONT, size: 13 },
      },
      overlaying: "y",
      side: "right",
      range: [0, rainHi],
      dtick: rainHi <= 5 ? 0.5 : rainHi <= 10 ? 1 : rainHi <= 20 ? 2 : 5,
      showgrid: false,
      zeroline: false,
      linecolor: CHART_SURFACE.axisLine,
      ticks: "outside",
      tickfont: { ...CHART_FONT, size: 11 },
    },
  };

  return (
    <>
      <Plot
        data={traces}
        layout={layout}
        config={plotlyConfigForExport(plotExportBasename)}
        style={{ width: "100%", height: chartHeight }}
        useResizeHandler
      />
      <Text size="xs" c="dimmed" mt="xs">
        Wind speed is shown in MCL teal (lighter teal at {WEATHER_DISCOUNT.windSpeedMs} m/s or above). Rainfall
        is shown as darker-teal downward triangles only when rainfall is greater than zero (those intervals
        are often discounted when interpreting noise on the charts above).
      </Text>
    </>
  );
}

