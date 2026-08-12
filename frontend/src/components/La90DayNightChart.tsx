import { Badge, Button, Group, ScrollArea, Select, Stack, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPhoto } from "@tabler/icons-react";
import { useMemo, useRef, useState } from "react";
import { Plot } from "../plotly";
import type { Data, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { downloadChartPngsFromContainer } from "../utils/downloadChartPngs";
import {
  CHART_FONT,
  CHART_SURFACE,
  MCL_BRAND,
  NOISE_COLORS,
  WEATHER_DISCOUNT,
  baseLayout,
  formatLoggerTimestamp,
  isExcludedFromAnalysis,
  isNightTimeLocal,
  isWeatherDiscountInterval,
  rainRunDiscountFlags,
  loggerPartsFromTs,
  nightPeriodLabelDateLocal,
  plotlyConfigForExport,
} from "./chartTheme";

type ExclusionMode = "weatherOnly" | "full";

interface Props {
  readings: NoiseReadingOut[];
  weatherAligned?: WeatherReadingOut[];
  onTogglePoint: (reading: NoiseReadingOut) => void;
  chartHeight?: number;
  plotExportBasename?: string;
  /** weatherOnly keeps manual exclusions in analysis; full omits manual and weather intervals. */
  exclusionMode?: ExclusionMode;
  variant?: "default" | "afterExclusions";
  showExcludedBlock?: boolean;
}

type PlotPoint = {
  ts: string;
  roundedDb: number;
  rawDb: number;
};

type Histogram = {
  x: string[];
  y: number[];
  categoryCount: number;
  maxOccurrences: number;
};

type BarSeries = "la90" | "laeq";

function solidBarMarker(series: BarSeries) {
  return {
    color: series === "la90" ? "#6E6E6E" : NOISE_COLORS.laeq,
    line: { color: MCL_BRAND.strokeSubtle, width: 1.2 },
    opacity: 0.94,
  };
}

function fmtOptDb(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toFixed(1);
}

function fmtOptWeather(v: number | null | undefined, decimals: number): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toFixed(decimals);
}

type ExcludedRow = {
  reading: NoiseReadingOut;
  weather: WeatherReadingOut | undefined;
};

function ExcludedNoiseWeatherBlock({ rows }: { rows: ExcludedRow[] }) {
  if (rows.length === 0) {
    return (
      <Text size="xs" c="dimmed">
        No excluded readings for this location.
      </Text>
    );
  }
  return (
    <>
      <Text size="sm" fw={600} mt="md">
        Excluded readings (noise and weather)
      </Text>
      <Text size="xs" c="dimmed" mb="xs">
        Manual exclusions and intervals omitted for wind ≥{" "}
        {WEATHER_DISCOUNT.windSpeedMs} m/s, or rain {">"} {WEATHER_DISCOUNT.rainfallMm}{" "}
        mm in {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals.
        Wind speed and rainfall are aligned values for each row when available.
      </Text>
      <ScrollArea.Autosize mah={420} offsetScrollbars>
        <Table withTableBorder striped highlightOnHover withColumnBorders>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Timestamp</Table.Th>
              <Table.Th ta="right">LAeq (dB)</Table.Th>
              <Table.Th ta="right">LA90 (dB)</Table.Th>
              <Table.Th ta="right">LA10 (dB)</Table.Th>
              <Table.Th ta="right">LAFmax (dB)</Table.Th>
              <Table.Th ta="right">LAFmin (dB)</Table.Th>
              <Table.Th ta="right">Wind (m/s)</Table.Th>
              <Table.Th ta="right">Rain (mm)</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map(({ reading: r, weather: w }) => (
              <Table.Tr key={r.id}>
                <Table.Td>
                  <Text size="sm">{formatLoggerTimestamp(r.ts)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{r.db_level.toFixed(1)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptDb(r.la90)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptDb(r.la10)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptDb(r.lmax)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptDb(r.lmin)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptWeather(w?.wind_speed ?? null, 1)}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{fmtOptWeather(w?.rainfall ?? null, 2)}</Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea.Autosize>
    </>
  );
}

type SummaryStatistic = "mean" | "mode" | "median" | "all";
type PlotMetric = "la90" | "laeq" | "both";
type PeriodType = "day" | "night";
const NOISE_TITLE = "Noise";

type PeriodLevelRow = {
  periodType: PeriodType;
  periodLabel: string;
  periodLevel: number | null;
  samples: number;
  mean: number | null;
  median: number | null;
  modes: number[];
};

type IntervalAnalysisRow = {
  period: PeriodType;
  ts: string;
  laeqRaw: number | null;
  laeqRounded: number | null;
  la90Raw: number | null;
  la90Rounded: number | null;
};

function fmtOptIntDb(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "\u2014";
  return String(v);
}

function buildIntervalAnalysisRows(
  eligible: { reading: NoiseReadingOut }[],
): IntervalAnalysisRow[] {
  const rows: IntervalAnalysisRow[] = [];
  for (const { reading } of eligible) {
    const laeqPoint = plotPoint(reading, "laeq");
    const la90Point = plotPoint(reading, "la90");
    if (!laeqPoint && !la90Point) continue;
    rows.push({
      period: isNightTimeLocal(reading.ts) ? "night" : "day",
      ts: reading.ts,
      laeqRaw: laeqPoint?.rawDb ?? null,
      laeqRounded: laeqPoint?.roundedDb ?? null,
      la90Raw: la90Point?.rawDb ?? null,
      la90Rounded: la90Point?.roundedDb ?? null,
    });
  }
  rows.sort((a, b) => a.ts.localeCompare(b.ts));
  return rows;
}

function IntervalAnalysisValuesTable({
  rows,
  titleSuffix = "",
}: {
  rows: IntervalAnalysisRow[];
  titleSuffix?: string;
}) {
  if (rows.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No included daytime or night-time intervals remain for LA90/LAeq analysis.
      </Text>
    );
  }

  const dayRows = rows.filter((r) => r.period === "day");
  const nightRows = rows.filter((r) => r.period === "night");
  const colCount = 5;

  const Section = ({
    label,
    windowLabel,
    color,
    items,
  }: {
    label: string;
    windowLabel: string;
    color: string;
    items: IntervalAnalysisRow[];
  }) => {
    if (items.length === 0) return null;
    return (
      <>
        <Table.Tr style={{ background: MCL_BRAND.surfaceTint }}>
          <Table.Th colSpan={colCount}>
            <Group gap="xs">
              <Badge color={color} variant="light" size="sm">
                {label}
              </Badge>
              <Text size="xs" c="dimmed">
                {windowLabel} · {items.length} interval{items.length === 1 ? "" : "s"}
              </Text>
            </Group>
          </Table.Th>
        </Table.Tr>
        {items.map((r) => (
          <Table.Tr key={`${r.period}-${r.ts}`}>
            <Table.Td>
              <Text size="sm">{formatLoggerTimestamp(r.ts)}</Text>
            </Table.Td>
            <Table.Td ta="right">
              <Text size="sm">{fmtOptDb(r.laeqRaw)}</Text>
            </Table.Td>
            <Table.Td ta="right">
              <Text size="sm">{fmtOptIntDb(r.laeqRounded)}</Text>
            </Table.Td>
            <Table.Td ta="right">
              <Text size="sm">{fmtOptDb(r.la90Raw)}</Text>
            </Table.Td>
            <Table.Td ta="right">
              <Text size="sm">{fmtOptIntDb(r.la90Rounded)}</Text>
            </Table.Td>
          </Table.Tr>
        ))}
      </>
    );
  };

  return (
    <>
      <Text size="sm" fw={600} mt="sm">
        {`LA90 and LAeq interval values${titleSuffix}`}
      </Text>
      <Text size="xs" c="dimmed" mb="xs">
        Included intervals used in the daytime and night-time statistical analysis (same
        exclusions as the graphs). Rounded columns match the occurrence histograms.
      </Text>
      <ScrollArea.Autosize mah={480} offsetScrollbars>
        <Table
          withTableBorder
          striped
          highlightOnHover
          withColumnBorders
          stickyHeader
          fz="sm"
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Timestamp</Table.Th>
              <Table.Th ta="right">LAeq (dB)</Table.Th>
              <Table.Th ta="right">LAeq rounded (dB)</Table.Th>
              <Table.Th ta="right">LA90 (dB)</Table.Th>
              <Table.Th ta="right">LA90 rounded (dB)</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Section
              label="Daytime"
              windowLabel="07:00 – 23:00"
              color="cyan"
              items={dayRows}
            />
            <Section
              label="Night-time"
              windowLabel="23:00 – 07:00"
              color="teal"
              items={nightRows}
            />
          </Table.Tbody>
        </Table>
      </ScrollArea.Autosize>
    </>
  );
}

function la90Value(reading: NoiseReadingOut): number | null {
  const v = reading.la90;
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

function metricRawValue(
  reading: NoiseReadingOut,
  metric: PlotMetric,
): number | null {
  const raw = metric === "laeq" ? reading.db_level : la90Value(reading);
  if (typeof raw !== "number" || Number.isNaN(raw)) return null;
  return raw;
}

function plotPoint(
  reading: NoiseReadingOut,
  metric: "la90" | "laeq",
): PlotPoint | null {
  const raw = metricRawValue(reading, metric);
  if (raw === null) return null;
  return { ts: reading.ts, rawDb: raw, roundedDb: Math.round(raw) };
}

function metricDisplayName(metric: PlotMetric): string {
  if (metric === "both") return "LA90 + Measured LAeq";
  return metric === "laeq" ? "Measured LAeq" : "LA90";
}

function plotExportCaption(period: "day" | "night", metric: "la90" | "laeq" | "both"): string {
  const periodLabel = period === "day" ? "Daytime" : "Night-time";
  if (metric === "both") return `${periodLabel} LA90 and LAeq analysis`;
  return `${periodLabel} ${metricDisplayName(metric)} analysis`;
}

type OccurrencePlotProps = {
  caption: string;
  points: PlotPoint[];
  series: BarSeries;
  metricLabel: string;
  traceName: string;
  layoutTitle: string;
  exportBasename: string;
  chartHeight: number;
};

function OccurrencePlot({
  caption,
  points,
  series,
  metricLabel,
  traceName,
  layoutTitle,
  exportBasename,
  chartHeight,
}: OccurrencePlotProps) {
  if (points.length === 0) return null;
  const histogram = buildHistogram(points);
  return (
    <div data-export-caption={caption}>
      <Plot
        data={[
          buildOccurrenceTrace(points, traceName, series, metricLabel),
        ]}
        layout={buildLayout(
          `${layoutTitle} - ${points.length} occurrences in sample period`,
          histogram.categoryCount,
          histogram.maxOccurrences,
        )}
        config={plotlyConfigForExport(exportBasename)}
        style={{ width: "100%", height: chartHeight }}
        useResizeHandler
      />
    </div>
  );
}

type CombinedOccurrencePlotProps = {
  caption: string;
  la90Points: PlotPoint[];
  laeqPoints: PlotPoint[];
  period: "day" | "night";
  exportBasename: string;
  chartHeight: number;
};

function CombinedOccurrencePlot({
  caption,
  la90Points,
  laeqPoints,
  period,
  exportBasename,
  chartHeight,
}: CombinedOccurrencePlotProps) {
  if (la90Points.length === 0 && laeqPoints.length === 0) return null;
  const periodWindow = period === "day" ? "07:00-23:00" : "23:00-07:00";
  // One shared dB axis so neither series is clipped when their ranges differ.
  const domain = sharedDbDomain(la90Points, laeqPoints);
  const la90Hist = buildHistogram(la90Points, domain);
  const laeqHist = buildHistogram(laeqPoints, domain);
  const categoryCount = domain
    ? domain.maxDb - domain.minDb + 1
    : Math.max(la90Hist.categoryCount, laeqHist.categoryCount);
  return (
    <div data-export-caption={caption}>
      <Plot
        data={[
          ...(la90Points.length > 0
            ? [
                buildOccurrenceTrace(
                  la90Points,
                  "LA90",
                  "la90",
                  "Rounded LA90",
                  domain,
                ),
              ]
            : []),
          ...(laeqPoints.length > 0
            ? [
                buildOccurrenceTrace(
                  laeqPoints,
                  "LAeq",
                  "laeq",
                  "Rounded measured LAeq",
                  domain,
                ),
              ]
            : []),
        ]}
        layout={{
          ...buildLayout(
            `${period === "day" ? "Daytime" : "Night-time"} statistical analysis (LA90 + Measured LAeq, ${periodWindow})`,
            categoryCount,
            Math.max(la90Hist.maxOccurrences, laeqHist.maxOccurrences),
          ),
          barmode: "group",
        }}
        config={plotlyConfigForExport(exportBasename)}
        style={{ width: "100%", height: chartHeight }}
        useResizeHandler
      />
    </div>
  );
}

function isStatisticalExcludedByWeather(
  weather: WeatherReadingOut | undefined,
  rainRunDiscounted: boolean,
): boolean {
  return isWeatherDiscountInterval(weather, rainRunDiscounted);
}

function buildLayout(
  title: string,
  categoryCount: number,
  maxOccurrences: number,
): Partial<Layout> {
  const layout = baseLayout();
  layout.title = {
    text: `${NOISE_TITLE} - ${title}`,
    x: 0.02,
    xanchor: "left",
    font: { ...CHART_FONT, size: 15 },
  };
  layout.bargap = 0.18;
  layout.margin = { ...(layout.margin ?? {}), t: 48 };
  if (layout.xaxis && typeof layout.xaxis === "object" && !Array.isArray(layout.xaxis)) {
    layout.xaxis = {
      ...layout.xaxis,
      type: "category",
      title: {
        text: "Sound pressure level (dB)",
        font: { ...CHART_FONT, size: 13 },
      },
      tickangle: 0,
      dtick: undefined,
      tickformat: undefined,
      gridcolor: CHART_SURFACE.gridMajor,
      minor: undefined,
      ...(categoryCount > 0
        ? { range: [-0.5, categoryCount - 0.5], autorange: false }
        : {}),
    };
  }
  if (layout.yaxis && typeof layout.yaxis === "object" && !Array.isArray(layout.yaxis)) {
    layout.yaxis = {
      ...layout.yaxis,
      title: { text: "Number of occurences", font: { ...CHART_FONT, size: 13 } },
      range: [0, maxOccurrences + 5],
      autorange: false,
      dtick: 5,
      gridcolor: CHART_SURFACE.gridMajor,
      minor: {
        dtick: 5,
        showgrid: true,
        gridcolor: CHART_SURFACE.gridMinor,
        gridwidth: 1,
      },
    };
  }
  return layout;
}

function buildOccurrenceTrace(
  points: PlotPoint[],
  traceName: string,
  series: BarSeries,
  metricLabel: string,
  domain?: { minDb: number; maxDb: number },
): Data {
  const histogram = buildHistogram(points, domain);
  return {
    type: "bar",
    name: traceName,
    x: histogram.x,
    y: histogram.y,
    marker: solidBarMarker(series),
    hovertemplate:
      `<b>${metricLabel}</b>: %{x} dB<br><b>Occurrences</b>: %{y}<extra></extra>`,
  };
}

function buildHistogram(
  points: PlotPoint[],
  domain?: { minDb: number; maxDb: number },
): Histogram {
  const counts = new Map<number, number>();
  for (const p of points) {
    counts.set(p.roundedDb, (counts.get(p.roundedDb) ?? 0) + 1);
  }
  const ordered = [...counts.keys()].sort((a, b) => a - b);
  if (ordered.length === 0 && !domain) {
    return {
      x: [],
      y: [],
      categoryCount: 0,
      maxOccurrences: 1,
    };
  }
  const minDb = domain?.minDb ?? ordered[0]!;
  const maxDb = domain?.maxDb ?? ordered[ordered.length - 1]!;
  if (!Number.isFinite(minDb) || !Number.isFinite(maxDb) || maxDb < minDb) {
    return {
      x: [],
      y: [],
      categoryCount: 0,
      maxOccurrences: 1,
    };
  }
  const fullRange = Array.from(
    { length: maxDb - minDb + 1 },
    (_, i) => minDb + i,
  );
  const y = fullRange.map((db) => counts.get(db) ?? 0);
  const max = y.length > 0 ? Math.max(...y) : 0;
  return {
    x: fullRange.map((db) => `${db}`),
    y,
    categoryCount: fullRange.length,
    maxOccurrences: Number.isFinite(max) && max > 0 ? max : 1,
  };
}

/** Shared integer dB axis spanning every rounded sample in the given series. */
function sharedDbDomain(
  ...seriesPoints: PlotPoint[][]
): { minDb: number; maxDb: number } | undefined {
  let minDb = Number.POSITIVE_INFINITY;
  let maxDb = Number.NEGATIVE_INFINITY;
  for (const points of seriesPoints) {
    for (const p of points) {
      if (p.roundedDb < minDb) minDb = p.roundedDb;
      if (p.roundedDb > maxDb) maxDb = p.roundedDb;
    }
  }
  if (!Number.isFinite(minDb) || !Number.isFinite(maxDb)) return undefined;
  return { minDb, maxDb };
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

function statisticLabel(stat: SummaryStatistic): string {
  if (stat === "all") return "All statistics";
  if (stat === "mean") return "Mean";
  if (stat === "mode") return "Mode";
  return "Median";
}

function statisticValueText(values: number[], stat: SummaryStatistic): string {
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
  return `${modes.map((m) => `${m} dB`).join(", ")}`;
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

/** Energy-averaged period level (LAeq convention), rounded to whole dB. */
function periodLogLevel(rawValues: number[]): number | null {
  const avg = logAverageDb(rawValues);
  if (avg == null || !Number.isFinite(avg)) return null;
  return Math.round(avg);
}

function buildPeriodRow(
  periodType: PeriodType,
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

function variantSuffix(variant: "default" | "afterExclusions"): string {
  return variant === "afterExclusions" ? " (after exclusions)" : "";
}

export default function La90DayNightChart({
  readings,
  weatherAligned,
  onTogglePoint: _onTogglePoint,
  chartHeight = 380,
  plotExportBasename = "la90",
  exclusionMode = "full",
  variant = "default",
  showExcludedBlock = true,
}: Props) {
  const labelSuffix = variantSuffix(variant);
  const chartRootRef = useRef<HTMLDivElement>(null);
  const [exportingPngs, setExportingPngs] = useState(false);
  const [summaryStat, setSummaryStat] = useState<SummaryStatistic>("all");
  const aligned =
    weatherAligned &&
    weatherAligned.length === readings.length &&
    readings.length > 0;
  const rainFlags = useMemo(
    () => (aligned ? rainRunDiscountFlags(weatherAligned) : []),
    [aligned, weatherAligned],
  );

  const excludedRows = useMemo<ExcludedRow[]>(() => {
    return readings
      .map((reading, i) => ({
        reading,
        weather: aligned ? weatherAligned?.[i] : undefined,
        rainRun: Boolean(rainFlags[i]),
      }))
      .filter(({ reading, weather, rainRun }) =>
        isExcludedFromAnalysis(reading, weather, rainRun),
      )
      .sort((a, b) => a.reading.ts.localeCompare(b.reading.ts));
  }, [readings, weatherAligned, aligned, rainFlags]);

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

  const hasAnyData =
    daytimeLa90Points.length +
      nighttimeLa90Points.length +
      daytimeLaeqPoints.length +
      nighttimeLaeqPoints.length >
    0;

  if (!hasAnyData) {
    return (
      <Stack gap="md" w="100%">
        <Text size="sm" c="dimmed">
          No statistical LA90 samples available
          {exclusionMode === "full"
            ? " after excluding user-flagged points and"
            : " after excluding"}{" "}
          intervals with wind speed {WEATHER_DISCOUNT.windSpeedMs} m/s or greater, or rainfall
          greater than {WEATHER_DISCOUNT.rainfallMm} mm in{" "}
          {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals
          {labelSuffix}.
        </Text>
        {showExcludedBlock ? <ExcludedNoiseWeatherBlock rows={excludedRows} /> : null}
      </Stack>
    );
  }

  const periodLa90Rows = buildPeriodRows(daytimeLa90Points, nighttimeLa90Points);
  const periodLaeqRows = buildPeriodRows(daytimeLaeqPoints, nighttimeLaeqPoints);
  const intervalAnalysisRows = buildIntervalAnalysisRows(eligible);
  const daytimeLa90Values = useMemo(
    () => daytimeLa90Points.map((p) => p.roundedDb),
    [daytimeLa90Points],
  );
  const nighttimeLa90Values = useMemo(
    () => nighttimeLa90Points.map((p) => p.roundedDb),
    [nighttimeLa90Points],
  );
  const daytimeLaeqValues = useMemo(
    () => daytimeLaeqPoints.map((p) => p.roundedDb),
    [daytimeLaeqPoints],
  );
  const nighttimeLaeqValues = useMemo(
    () => nighttimeLaeqPoints.map((p) => p.roundedDb),
    [nighttimeLaeqPoints],
  );

  const handleDownloadAllPngs = async () => {
    const root = chartRootRef.current;
    if (!root) {
      notifications.show({
        title: "Export failed",
        message: "Chart area is not ready.",
        color: "red",
      });
      return;
    }

    setExportingPngs(true);
    try {
      const count = await downloadChartPngsFromContainer(
        root,
        plotExportBasename,
        "LA90 LAeq analysis",
      );
      notifications.show({
        title: "Downloaded",
        message:
          count === 1
            ? "1 chart saved in ZIP (PNG inside)."
            : `${count} charts saved in one ZIP file (PNG images inside).`,
        color: "green",
      });
    } catch (err) {
      notifications.show({
        title: "PNG export failed",
        message: err instanceof Error ? err.message : "Unknown error",
        color: "red",
      });
    } finally {
      setExportingPngs(false);
    }
  };

  return (
    <div ref={chartRootRef} style={{ width: "100%" }}>
    <Stack gap="md" w="100%">
      <Group justify="flex-start" align="end" wrap="wrap">
        <Select
          label="Summary statistic"
          value={summaryStat}
          onChange={(v) => {
            if (v === "mean" || v === "mode" || v === "median" || v === "all") {
              setSummaryStat(v);
            }
          }}
          data={[
            { value: "all", label: "All (mean, median, mode)" },
            { value: "mean", label: "Mean" },
            { value: "mode", label: "Mode" },
            { value: "median", label: "Median" },
          ]}
          w={220}
        />
        <Button
          size="sm"
          variant="light"
          leftSection={<IconPhoto size={18} />}
          loading={exportingPngs}
          onClick={() => void handleDownloadAllPngs()}
        >
          Download all graphs (ZIP)
        </Button>
      </Group>

      <Text size="sm" fw={600}>
        {`LA90 analysis${labelSuffix}`}
      </Text>
      <OccurrencePlot
        caption={plotExportCaption("day", "la90")}
        points={daytimeLa90Points}
        series="la90"
        metricLabel="Rounded LA90"
        traceName="LA90 occurrences"
        layoutTitle={`Daytime statistical analysis (LA90, 07:00-23:00)${labelSuffix}`}
        exportBasename={`${plotExportBasename}-la90-daytime`}
        chartHeight={chartHeight}
      />
      {daytimeLa90Points.length === 0 ? (
        <Text size="sm" c="dimmed">
          No daytime LA90 occurrences remain after applying exclusions.
        </Text>
      ) : null}
      <OccurrencePlot
        caption={plotExportCaption("night", "la90")}
        points={nighttimeLa90Points}
        series="la90"
        metricLabel="Rounded LA90"
        traceName="LA90 occurrences"
        layoutTitle={`Night-time statistical analysis (LA90, 23:00-07:00)${labelSuffix}`}
        exportBasename={`${plotExportBasename}-la90-nighttime`}
        chartHeight={chartHeight}
      />
      {nighttimeLa90Points.length === 0 ? (
        <Text size="sm" c="dimmed">
          No night-time LA90 occurrences remain after applying exclusions.
        </Text>
      ) : null}

      <Text size="sm" fw={600} mt="sm">
        {`Measured LAeq analysis${labelSuffix}`}
      </Text>
      <OccurrencePlot
        caption={plotExportCaption("day", "laeq")}
        points={daytimeLaeqPoints}
        series="laeq"
        metricLabel="Rounded measured LAeq"
        traceName="LAeq occurrences"
        layoutTitle={`Daytime statistical analysis (Measured LAeq, 07:00-23:00)${labelSuffix}`}
        exportBasename={`${plotExportBasename}-laeq-daytime`}
        chartHeight={chartHeight}
      />
      {daytimeLaeqPoints.length === 0 ? (
        <Text size="sm" c="dimmed">
          No daytime LAeq occurrences remain after applying exclusions.
        </Text>
      ) : null}
      <OccurrencePlot
        caption={plotExportCaption("night", "laeq")}
        points={nighttimeLaeqPoints}
        series="laeq"
        metricLabel="Rounded measured LAeq"
        traceName="LAeq occurrences"
        layoutTitle={`Night-time statistical analysis (Measured LAeq, 23:00-07:00)${labelSuffix}`}
        exportBasename={`${plotExportBasename}-laeq-nighttime`}
        chartHeight={chartHeight}
      />
      {nighttimeLaeqPoints.length === 0 ? (
        <Text size="sm" c="dimmed">
          No night-time LAeq occurrences remain after applying exclusions.
        </Text>
      ) : null}

      <Text size="sm" fw={600} mt="sm">
        {`LA90 and measured LAeq combined${labelSuffix}`}
      </Text>
      <CombinedOccurrencePlot
        caption={plotExportCaption("day", "both")}
        la90Points={daytimeLa90Points}
        laeqPoints={daytimeLaeqPoints}
        period="day"
        exportBasename={`${plotExportBasename}-both-daytime`}
        chartHeight={chartHeight}
      />
      <CombinedOccurrencePlot
        caption={plotExportCaption("night", "both")}
        la90Points={nighttimeLa90Points}
        laeqPoints={nighttimeLaeqPoints}
        period="night"
        exportBasename={`${plotExportBasename}-both-nighttime`}
        chartHeight={chartHeight}
      />

      <IntervalAnalysisValuesTable
        rows={intervalAnalysisRows}
        titleSuffix={labelSuffix}
      />

      <Text size="sm" fw={600}>
        {`Statistical summary${labelSuffix}`}
      </Text>
      {summaryStat === "all" ? (
        <Table withTableBorder striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Period</Table.Th>
              <Table.Th>LA90 mean</Table.Th>
              <Table.Th>LA90 median</Table.Th>
              <Table.Th>LA90 mode</Table.Th>
              <Table.Th>LAeq mean</Table.Th>
              <Table.Th>LAeq median</Table.Th>
              <Table.Th>LAeq mode</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Table.Tr>
              <Table.Td>Day</Table.Td>
              <Table.Td>{statisticValueText(daytimeLa90Values, "mean")}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLa90Values, "median")}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLa90Values, "mode")}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLaeqValues, "mean")}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLaeqValues, "median")}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLaeqValues, "mode")}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>Night</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLa90Values, "mean")}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLa90Values, "median")}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLa90Values, "mode")}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLaeqValues, "mean")}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLaeqValues, "median")}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLaeqValues, "mode")}</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>
      ) : (
        <Table withTableBorder striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Period</Table.Th>
              <Table.Th>{`LA90 ${statisticLabel(summaryStat)}`}</Table.Th>
              <Table.Th>{`LAeq ${statisticLabel(summaryStat)}`}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Table.Tr>
              <Table.Td>Day</Table.Td>
              <Table.Td>{statisticValueText(daytimeLa90Values, summaryStat)}</Table.Td>
              <Table.Td>{statisticValueText(daytimeLaeqValues, summaryStat)}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>Night</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLa90Values, summaryStat)}</Table.Td>
              <Table.Td>{statisticValueText(nighttimeLaeqValues, summaryStat)}</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>
      )}

      {periodLa90Rows.length > 0 || periodLaeqRows.length > 0 ? (
        <>
          <Text size="sm" fw={600}>
            {`Period LA90/LAeq summary${labelSuffix}`}
          </Text>
          <Table withTableBorder striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Period</Table.Th>
                <Table.Th>Time window</Table.Th>
                <Table.Th ta="right">LA90 period level (dB)</Table.Th>
                {summaryStat === "all" ? (
                  <>
                    <Table.Th ta="right">LA90 mean (dB)</Table.Th>
                    <Table.Th ta="right">LA90 median (dB)</Table.Th>
                    <Table.Th ta="right">LA90 mode (dB)</Table.Th>
                  </>
                ) : (
                  <Table.Th ta="right">{`LA90 ${statisticLabel(summaryStat)} (dB)`}</Table.Th>
                )}
                <Table.Th ta="right">LAeq period level (dB)</Table.Th>
                {summaryStat === "all" ? (
                  <>
                    <Table.Th ta="right">LAeq mean (dB)</Table.Th>
                    <Table.Th ta="right">LAeq median (dB)</Table.Th>
                    <Table.Th ta="right">LAeq mode (dB)</Table.Th>
                  </>
                ) : (
                  <Table.Th ta="right">{`LAeq ${statisticLabel(summaryStat)} (dB)`}</Table.Th>
                )}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {periodLa90Rows.map((row, idx) => {
                const laeqRow = periodLaeqRows[idx];
                return (
                  <Table.Tr key={`${row.periodType}-${row.periodLabel}`}>
                    <Table.Td>
                      {row.periodType === "day" ? "Daytime (16h)" : "Night-time (8h)"}
                    </Table.Td>
                    <Table.Td>{row.periodLabel}</Table.Td>
                    <Table.Td ta="right">{row.periodLevel ?? "N/A"}</Table.Td>
                    {summaryStat === "all" ? (
                      <>
                        <Table.Td ta="right">{formatPeriodMean(row.mean)}</Table.Td>
                        <Table.Td ta="right">{formatPeriodMean(row.median)}</Table.Td>
                        <Table.Td ta="right">{formatPeriodModes(row.modes)}</Table.Td>
                      </>
                    ) : (
                      <Table.Td ta="right">
                        {summaryStat === "mean"
                          ? formatPeriodMean(row.mean)
                          : summaryStat === "median"
                            ? formatPeriodMean(row.median)
                            : formatPeriodModes(row.modes)}
                      </Table.Td>
                    )}
                    <Table.Td ta="right">{laeqRow?.periodLevel ?? "N/A"}</Table.Td>
                    {summaryStat === "all" ? (
                      <>
                        <Table.Td ta="right">{formatPeriodMean(laeqRow?.mean ?? null)}</Table.Td>
                        <Table.Td ta="right">{formatPeriodMean(laeqRow?.median ?? null)}</Table.Td>
                        <Table.Td ta="right">
                          {formatPeriodModes(laeqRow?.modes ?? [])}
                        </Table.Td>
                      </>
                    ) : (
                      <Table.Td ta="right">
                        {!laeqRow
                          ? "N/A"
                          : summaryStat === "mean"
                            ? formatPeriodMean(laeqRow.mean)
                            : summaryStat === "median"
                              ? formatPeriodMean(laeqRow.median)
                              : formatPeriodModes(laeqRow.modes)}
                      </Table.Td>
                    )}
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </>
      ) : null}

      <Text size="xs" c="dimmed">
        Six statistical analysis graphs are shown: LA90 daytime and night-time, measured LAeq
        daytime and night-time, and combined LA90 + LAeq for each period. Each plots occurrence
        counts of values rounded to the nearest whole dB. Intervals are omitted when wind speed is{" "}
        {WEATHER_DISCOUNT.windSpeedMs} m/s or greater, or rainfall is greater than{" "}
        {WEATHER_DISCOUNT.rainfallMm} mm in {WEATHER_DISCOUNT.minConcurrentRainIntervals}+
        consecutive intervals
        {exclusionMode === "full"
          ? ", and manually excluded periods are omitted."
          : ". Manually excluded periods remain in these graphs; see the analysis summary below after applying period exclusions."}
      </Text>

      {showExcludedBlock ? <ExcludedNoiseWeatherBlock rows={excludedRows} /> : null}
    </Stack>
    </div>
  );
}
