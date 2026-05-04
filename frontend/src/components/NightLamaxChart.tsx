import { Button, Group, Stack, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFileSpreadsheet, IconFileTypeDoc } from "@tabler/icons-react";
import { Fragment } from "react";
import Plot from "react-plotly.js";
import type { Data, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";
import {
  CHART_FONT,
  CHART_SURFACE,
  INTERNAL_LAMAX_REFERENCE_DB,
  INTERNAL_LAMAX_REFERENCE_LINE,
  NOISE_COLORS,
  NOISE_CHART_X_HOURLY_DTICK_MS,
  WEATHER_DISCOUNT,
  baseLayout,
  isNightTimeLocal,
  isWeatherDiscountInterval,
  nightPeriodLabelDateLocal,
  type NightInternalRefGraphValue,
  plotlyConfigForExport,
} from "./chartTheme";

import {
  downloadNightLamaxExcel,
  downloadNightLamaxWord,
  slugifyFileBase,
  type NightLamaxDualAdjustDb,
  type NightLamaxTableExportInput,
} from "../utils/exportNightLamaxTable";

interface Props {
  readings: NoiseReadingOut[];
  weatherAligned?: WeatherReadingOut[];
  onTogglePoint: (reading: NoiseReadingOut) => void;
  chartHeight?: number;
  /** Used for export filenames (e.g. location label). */
  exportFileBase?: string;
}

function lamaxValue(r: NoiseReadingOut): number | null {
  const v = r.lmax;
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

/**
 * LAmax shown on charts / table / exports: subtract a fixed correction from the raw level,
 * then round up to a whole dB.
 */
function displayNightLamaxDb(rawDb: number, subtractDb: number): number {
  return Math.ceil(rawDb - subtractDb);
}

/** DD/MM/YYYY to match {@link DailySummaryTable} night rows. */
function formatSummaryDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return iso;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** Next/previous calendar day as YYYY-MM-DD (local). */
function addCalendarDaysYmd(ymd: string, days: number): string {
  const [yStr, mStr, dStr] = ymd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!yStr || !mStr || !dStr || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return ymd;
  }
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** Night span with calendar date at 23:00 and following calendar date at 07:00. */
function formatNightPeriodTitleTimespan(periodDateYmd: string): string {
  const morningDate = addCalendarDaysYmd(periodDateYmd, 1);
  return `${formatSummaryDate(periodDateYmd)} 23:00 hrs – ${formatSummaryDate(morningDate)} 07:00 hrs`;
}

/** Bar thickness on the date axis (ms), from typical spacing between samples. */
function barWidthMsFromTimestamps(sortedIsoStrings: string[]): number {
  const times = sortedIsoStrings
    .map((s) => new Date(s).getTime())
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => a - b);
  if (times.length < 2) return 15 * 60 * 1000;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const g = times[i] - times[i - 1];
    if (g > 0) gaps.push(g);
  }
  if (gaps.length === 0) return 15 * 60 * 1000;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)]!;
  const w = median * 0.85;
  return Math.min(Math.max(w, 2 * 60 * 1000), 6 * 60 * 60 * 1000);
}

const LAMAX_LEVEL_SUBTRACT_15_DB = 15;
const LAMAX_LEVEL_SUBTRACT_30_DB = 30;

/** Line/markers styling for LAmax −15 / −30 overlays (distinct from per-night LAmax bar fills). */
const NIGHT_LAMAX_ADJUSTED_BAR: Record<
  NightLamaxDualAdjustDb,
  { fill: string; lineDefault: string; mantineC: string }
> = {
  15: {
    fill: "#14b8a6",
    lineDefault: "rgba(13, 148, 136, 0.55)",
    mantineC: "teal.7",
  },
  30: {
    fill: "#ca8a04",
    lineDefault: "rgba(161, 98, 7, 0.52)",
    mantineC: "yellow.8",
  },
};

/** Measured LAmax bar fill on night charts (classic turquoise). */
const NIGHT_LAMAX_MEASURED_BAR_FILL = "#40e0d0";

/** Left padding before the earliest plotted sample (still within statutory night). */
const NIGHT_CHART_X_PADDING_BEFORE_FIRST_MS = 30 * 60 * 1000;

/** Statutory night window [23:00 start day, 07:00 next calendar day] as epoch ms for `xaxis.range`. */
function nightPeriodXAxisRangeMs(periodDateYmd: string): [number, number] | null {
  const [yStr, mStr, dStr] = periodDateYmd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!yStr || !mStr || !dStr || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return null;
  }
  const start = new Date(y, m - 1, d, 23, 0, 0, 0);
  const end = new Date(y, m - 1, d + 1, 7, 0, 0, 0);
  return [start.getTime(), end.getTime()];
}

/** X-axis range: statutory night end, start eased left before first data when possible. */
function nightPeriodXAxisRangeWithLeadingPad(
  periodDateYmd: string,
  dataTimesMs: number[],
): [number, number] | null {
  const statutory = nightPeriodXAxisRangeMs(periodDateYmd);
  if (!statutory) return null;
  const [statStart, statEnd] = statutory;
  const valid = dataTimesMs.filter((t) => !Number.isNaN(t));
  if (valid.length === 0) return [statStart, statEnd];
  const tMin = Math.min(...valid);
  const rangeStart = Math.max(
    statStart,
    tMin - NIGHT_CHART_X_PADDING_BEFORE_FIRST_MS,
  );
  return [rangeStart, statEnd];
}

/** Fallback level for excluded markers when LAmax is missing. */
function excludedPlotY(r: NoiseReadingOut): number | null {
  const m = lamaxValue(r);
  if (m !== null) return m;
  const db = r.db_level;
  return typeof db === "number" && !Number.isNaN(db) ? db : null;
}

export default function NightLamaxChart({
  readings,
  weatherAligned,
  onTogglePoint,
  chartHeight = 420,
  exportFileBase,
}: Props) {
  const {
    nightInternalRef,
    showNightLamaxMinus15,
    showNightLamaxMinus30,
  } = useAnalysisChartFilters();
  const activeSubtractsDb: NightLamaxDualAdjustDb[] = [
    ...(showNightLamaxMinus15 ? [LAMAX_LEVEL_SUBTRACT_15_DB as const] : []),
    ...(showNightLamaxMinus30 ? [LAMAX_LEVEL_SUBTRACT_30_DB as const] : []),
  ];
  const aligned =
    weatherAligned &&
    weatherAligned.length === readings.length &&
    readings.length > 0;

  /** −15 / −30 overlays only when every chart-eligible night row has LAmax (omitting windy/rainy intervals). */
  const suppressAdjustedDueToMissingLamax = readings.some((r, i) => {
    if (!isNightTimeLocal(r.ts) || r.excluded) return false;
    const w = aligned ? weatherAligned?.[i] : undefined;
    if (isWeatherDiscountInterval(w)) return false;
    return lamaxValue(r) === null;
  });
  const plottedSubtractsDb: NightLamaxDualAdjustDb[] = suppressAdjustedDueToMissingLamax
    ? []
    : activeSubtractsDb;
  const showGroupedAdjusted = plottedSubtractsDb.length > 0;

  type Pt = {
    x: string;
    lamaxRawDb: number;
    customdata: string;
    periodDate: string;
  };
  const pts: Pt[] = [];
  readings.forEach((r, i) => {
    if (!isNightTimeLocal(r.ts) || r.excluded) return;
    const rawDb = lamaxValue(r);
    if (rawDb === null) return;
    const w = aligned ? weatherAligned[i] : undefined;
    if (isWeatherDiscountInterval(w)) return;
    const periodDate = nightPeriodLabelDateLocal(r.ts);
    if (!periodDate) return;
    pts.push({
      x: r.ts,
      lamaxRawDb: rawDb,
      customdata: r.id,
      periodDate,
    });
  });
  pts.sort((a, b) => new Date(a.x).getTime() - new Date(b.x).getTime());

  const excludedNight = readings.filter(
    (r) => r.excluded && isNightTimeLocal(r.ts),
  );

  const excludedPts = excludedNight
    .map((r) => {
      const y = excludedPlotY(r);
      if (y === null) return null;
      return { r, y: displayNightLamaxDb(y, 0) };
    })
    .filter((p): p is { r: NoiseReadingOut; y: number } => p !== null);

  if (pts.length === 0 && excludedPts.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No night-time LAmax samples in 23:00–07:00 (local) with level data for this
        location
        {aligned
          ? ` after omitting intervals with wind speed above ${WEATHER_DISCOUNT.windSpeedMs} m/s or rainfall greater than 0 mm`
          : ""}
        .
      </Text>
    );
  }

  const periodOrder = [
    ...new Set([
      ...pts.map((p) => p.periodDate),
      ...excludedPts.map(({ r }) => nightPeriodLabelDateLocal(r.ts)).filter(Boolean),
    ]),
  ].sort();

  const includedNightWithLamax = readings.filter((r, i) => {
    if (!isNightTimeLocal(r.ts) || r.excluded) return false;
    if (lamaxValue(r) === null) return false;
    const w = aligned ? weatherAligned[i] : undefined;
    if (isWeatherDiscountInterval(w)) return false;
    return true;
  });

  let peakRawDb = -Infinity;
  for (const r of includedNightWithLamax) {
    peakRawDb = Math.max(peakRawDb, lamaxValue(r)!);
  }
  const overallPeakReadings =
    peakRawDb === -Infinity
      ? []
      : includedNightWithLamax
          .filter((r) => lamaxValue(r) === peakRawDb)
          .sort((a, b) => a.ts.localeCompare(b.ts));

  const byNightPeriod = new Map<string, NoiseReadingOut[]>();
  for (const r of includedNightWithLamax) {
    const key = nightPeriodLabelDateLocal(r.ts);
    if (!key) continue;
    const list = byNightPeriod.get(key);
    if (list) list.push(r);
    else byNightPeriod.set(key, [r]);
  }
  const nightPeriodTop5 = [...byNightPeriod.keys()]
    .sort()
    .map((periodDate) => ({
      periodDate,
      readings: [...(byNightPeriod.get(periodDate) ?? [])]
        .sort((a, b) => lamaxValue(b)! - lamaxValue(a)!)
        .slice(0, 5),
    }))
    .filter((s) => s.readings.length > 0);

  const buildNightLamaxExportInput = (): NightLamaxTableExportInput => {
    const subs = plottedSubtractsDb;
    return {
      adjustSubtractsDb: subs,
      overallPeak: overallPeakReadings.map((r) => {
        const raw = lamaxValue(r)!;
        return {
          timestampDisplay: new Date(r.ts).toLocaleString(),
          lamaxDb: displayNightLamaxDb(raw, 0).toFixed(0),
          lamaxAdjustedDb: subs.map((s) =>
            displayNightLamaxDb(raw, s).toFixed(0),
          ),
        };
      }),
      nights: nightPeriodTop5.map(({ periodDate, readings: nr }) => ({
        periodTitle: formatNightPeriodTitleTimespan(periodDate),
        rows: nr.map((row, i) => {
          const raw = lamaxValue(row)!;
          return {
            rank: i + 1,
            timestampDisplay: new Date(row.ts).toLocaleString(),
            lamaxDb: displayNightLamaxDb(raw, 0).toFixed(0),
            lamaxAdjustedDb: subs.map((s) =>
              displayNightLamaxDb(raw, s).toFixed(0),
            ),
          };
        }),
      })),
    };
  };

  const exportSlug = slugifyFileBase(exportFileBase ?? "night-lamax");

  const handleExportExcel = () => {
    try {
      downloadNightLamaxExcel(buildNightLamaxExportInput(), exportSlug);
      notifications.show({
        title: "Exported",
        message: "Night LAmax table downloaded as Excel (.xlsx).",
        color: "teal",
      });
    } catch (e) {
      notifications.show({
        title: "Excel export failed",
        message: e instanceof Error ? e.message : String(e),
        color: "red",
      });
    }
  };

  const handleExportWord = async () => {
    try {
      await downloadNightLamaxWord(buildNightLamaxExportInput(), exportSlug);
      notifications.show({
        title: "Exported",
        message: "Night LAmax table downloaded as Word (.docx).",
        color: "teal",
      });
    } catch (e) {
      notifications.show({
        title: "Word export failed",
        message: e instanceof Error ? e.message : String(e),
        color: "red",
      });
    }
  };

  const handleNightPlotClick = (ev: {
    points?: ReadonlyArray<{ customdata?: unknown }>;
  }) => {
    const pt = ev.points?.[0];
    if (!pt) return;
    const id = pt.customdata as string | undefined;
    if (!id) return;
    const reading = readings.find((r) => r.id === id);
    if (reading) onTogglePoint(reading);
  };

  const layoutForPeriod = (
    periodDate: string,
    dataTimesMs: number[],
    graphView: NightInternalRefGraphValue,
  ): Partial<Layout> => {
    const layout = baseLayout();
    if (!layout) return {};
    // Same outer plot height as graphs 1–2 (`chartHeight`); match their margins so the
    // data area is not shrunk by an oversized bottom margin (was b: 308 for a low legend).
    layout.margin = { ...(layout.margin ?? {}), t: 32, r: 72, b: 108, l: 74 };
    layout.bargap = 0.14;
    layout.bargroupgap = 0.06;
    if (layout.yaxis && typeof layout.yaxis === "object" && !Array.isArray(layout.yaxis)) {
      layout.yaxis = {
        ...layout.yaxis,
        title: {
          text: "LAmax (dB re 2\u00d710\u207b\u2075 Pa)",
          font: { ...CHART_FONT, size: 13 },
        },
        gridcolor: CHART_SURFACE.gridMajor,
        minor: {
          dtick: 5,
          showgrid: true,
          gridcolor: CHART_SURFACE.gridMinor,
          gridwidth: 1,
        },
      };
    }
    const rangeMs = nightPeriodXAxisRangeWithLeadingPad(periodDate, dataTimesMs);
    if (layout.xaxis && typeof layout.xaxis === "object" && !Array.isArray(layout.xaxis)) {
      layout.xaxis = {
        ...layout.xaxis,
        title: {
          text: "Time (hrs)",
          font: { ...CHART_FONT, size: 13 },
          standoff: 36,
        },
        automargin: true,
        ticklabelstandoff: 8,
        gridcolor: CHART_SURFACE.gridMajor,
        dtick: NOISE_CHART_X_HOURLY_DTICK_MS,
        tickformat: "%H:%M",
        ticklabelposition: "outside bottom",
        minor: {
          dtick: 30 * 60 * 1000,
          showgrid: true,
          gridcolor: CHART_SURFACE.gridMinor,
          gridwidth: 1,
        },
        ...(rangeMs ? { range: rangeMs, autorange: false } : {}),
      };
    }
    if (
      graphView === "internal45" &&
      rangeMs &&
      layout.yaxis &&
      typeof layout.yaxis === "object" &&
      !Array.isArray(layout.yaxis)
    ) {
      const yaxisRange =
        Array.isArray(layout.yaxis.range) && layout.yaxis.range.length >= 2
          ? layout.yaxis.range
          : ([20, 90] as [number, number]);
      const yLo = Number(yaxisRange[0]);
      const yHi = Number(yaxisRange[1]);
      if (
        INTERNAL_LAMAX_REFERENCE_DB >= yLo &&
        INTERNAL_LAMAX_REFERENCE_DB <= yHi
      ) {
        layout.shapes = [
          {
            type: "line",
            xref: "x",
            yref: "y",
            x0: new Date(rangeMs[0]).toISOString(),
            x1: new Date(rangeMs[1]).toISOString(),
            y0: INTERNAL_LAMAX_REFERENCE_DB,
            y1: INTERNAL_LAMAX_REFERENCE_DB,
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
            x0: new Date(rangeMs[0]).toISOString(),
            x1: new Date(rangeMs[1]).toISOString(),
            y0: INTERNAL_LAMAX_REFERENCE_DB,
            y1: INTERNAL_LAMAX_REFERENCE_DB,
            line: {
              color: INTERNAL_LAMAX_REFERENCE_LINE.color,
              width: INTERNAL_LAMAX_REFERENCE_LINE.width,
            },
            layer: "below",
          },
        ];
        layout.annotations = [
          {
            xref: "x",
            yref: "y",
            x: new Date(rangeMs[1]).toISOString(),
            y: INTERNAL_LAMAX_REFERENCE_DB,
            text: `${INTERNAL_LAMAX_REFERENCE_DB} dB`,
            showarrow: false,
            xanchor: "right",
            yanchor: "bottom",
            yshift: 4,
            font: {
              ...CHART_FONT,
              size: 13,
              color: INTERNAL_LAMAX_REFERENCE_LINE.color,
            },
          },
        ];
      }
    }
    return layout;
  };

  return (
    <>
      <Stack gap="lg" w="100%">
          {periodOrder.map((periodDate) => {
          const ppts = pts.filter((p) => p.periodDate === periodDate);
          const periodExcluded = excludedPts.filter(
            ({ r }) => nightPeriodLabelDateLocal(r.ts) === periodDate,
          );
          const dataTimesMs = [
            ...ppts.map((p) => new Date(p.x).getTime()),
            ...periodExcluded.map(({ r }) => new Date(r.ts).getTime()),
          ];
          const rangeMs = nightPeriodXAxisRangeWithLeadingPad(
            periodDate,
            dataTimesMs,
          );
          const layout = layoutForPeriod(
            periodDate,
            dataTimesMs,
            nightInternalRef,
          );

          const periodTraces: Data[] = [];
          if (ppts.length > 0) {
            const barWidthMs = barWidthMsFromTimestamps(ppts.map((p) => p.x));
            periodTraces.push({
              type: "bar",
              name: showGroupedAdjusted ? "Measured LAmax" : "LAmax",
              x: ppts.map((p) => p.x),
              y: ppts.map((p) => displayNightLamaxDb(p.lamaxRawDb, 0)),
              customdata: ppts.map((p) => p.customdata),
              width: barWidthMs,
              opacity: 0.96,
              marker: {
                color: NIGHT_LAMAX_MEASURED_BAR_FILL,
                line: {
                  width: 1.15,
                  color: "rgba(15, 23, 42, 0.42)",
                },
              },
              hovertemplate:
                `<b>${showGroupedAdjusted ? "Measured LAmax" : "LAmax"}</b>: %{y:.0f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>`,
            });
            for (const sub of plottedSubtractsDb) {
              const adjTheme = NIGHT_LAMAX_ADJUSTED_BAR[sub];
              periodTraces.push({
                type: "scatter",
                mode: "lines+markers",
                name: `LAmax −${sub} dB`,
                x: ppts.map((p) => p.x),
                y: ppts.map((p) =>
                  displayNightLamaxDb(p.lamaxRawDb, sub),
                ),
                customdata: ppts.map((p) => p.customdata),
                line: {
                  color: adjTheme.fill,
                  width: 2.75,
                  shape: "linear",
                },
                marker: {
                  size: 6.5,
                  color: adjTheme.fill,
                  line: {
                    width: 1,
                    color: adjTheme.lineDefault,
                  },
                },
                hovertemplate:
                  `<b>LAmax −${sub} dB</b>: %{y:.0f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>`,
              });
            }
          }
          if (periodExcluded.length > 0) {
            periodTraces.push({
              type: "scatter",
              mode: "markers",
              name: "Excluded",
              x: periodExcluded.map(({ r }) => r.ts),
              y: periodExcluded.map(({ y }) => y),
              customdata: periodExcluded.map(({ r }) => r.id),
              marker: {
                size: 8,
                symbol: "x",
                color: NOISE_COLORS.excluded,
                line: { width: 1.35, color: NOISE_COLORS.excluded },
              },
              opacity: 0.85,
              hovertemplate:
                "<b>Excluded</b>: %{y:.0f} dB<br>%{x|%d/%m/%Y %H:%M}<extra></extra>",
            });
          }
          layout.showlegend = periodTraces.length > 1;

          return (
            <Stack key={periodDate} gap="xs">
              <Text fw={600} size="sm">
                Night {formatNightPeriodTitleTimespan(periodDate)}
              </Text>
              <Plot
                data={periodTraces}
                layout={layout}
                config={plotlyConfigForExport(
                  `${exportSlug}-night-lamax-${periodDate}`,
                )}
                style={{ width: "100%", height: chartHeight }}
                useResizeHandler
                onClick={handleNightPlotClick}
              />
            </Stack>
          );
        })}
      </Stack>
      {suppressAdjustedDueToMissingLamax && activeSubtractsDb.length > 0 ? (
        <Text size="xs" c="orange.8" mt="sm">
          {`Some chart-eligible night-time readings have no LAmax value. LAmax −15 / −30 overlays (and matching table/export columns) stay off until every such row includes LAmax (intervals omitted for wind > ${WEATHER_DISCOUNT.windSpeedMs} m/s or rain > 0 mm do not count).`}
        </Text>
      ) : null}
      {nightPeriodTop5.length > 0 && (
        <>
          <Group justify="space-between" align="flex-end" wrap="wrap" mt="md">
            <Text size="sm" fw={600}>
              Top 5 highest LAmax per night (23:00–07:00)
            </Text>
            <Group gap="xs">
              <Button
                size="xs"
                variant="light"
                leftSection={<IconFileSpreadsheet size={16} />}
                onClick={handleExportExcel}
              >
                Excel
              </Button>
              <Button
                size="xs"
                variant="light"
                leftSection={<IconFileTypeDoc size={16} />}
                onClick={() => void handleExportWord()}
              >
                Word
              </Button>
            </Group>
          </Group>
          <Table mt="xs" withTableBorder striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th style={{ width: "3rem" }}>#</Table.Th>
                <Table.Th>Timestamp</Table.Th>
                <Table.Th ta="right">
                  {showGroupedAdjusted ? "Measured LAmax (dB)" : "LAmax (dB)"}
                </Table.Th>
                {plottedSubtractsDb.map((sub) => (
                  <Table.Th key={sub} ta="right">{`LAmax −${sub} (dB)`}</Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {overallPeakReadings.length > 0 &&
                overallPeakReadings.map((r, i) => (
                  <Table.Tr
                    key={r.id}
                    style={{
                      background: "rgba(245, 179, 1, 0.14)",
                    }}
                  >
                    {i === 0 ? (
                      <Table.Td
                        rowSpan={overallPeakReadings.length}
                        valign="top"
                      >
                        <Text size="sm" fw={600}>
                          Overall peak (night)
                        </Text>
                        {overallPeakReadings.length > 1 ? (
                          <Text size="xs" c="dimmed" mt={4}>
                            {overallPeakReadings.length} samples at this level
                          </Text>
                        ) : null}
                      </Table.Td>
                    ) : null}
                    <Table.Td>
                      <Text size="sm">
                        {new Date(r.ts).toLocaleString()}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm" fw={600}>
                        {displayNightLamaxDb(lamaxValue(r)!, 0).toFixed(0)}
                      </Text>
                    </Table.Td>
                    {plottedSubtractsDb.map((sub) => (
                      <Table.Td key={sub} ta="right">
                        <Text
                          size="sm"
                          fw={600}
                          c={NIGHT_LAMAX_ADJUSTED_BAR[sub].mantineC}
                        >
                          {displayNightLamaxDb(lamaxValue(r)!, sub).toFixed(0)}
                        </Text>
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              {nightPeriodTop5.map(({ periodDate, readings: periodRows }) => (
                <Fragment key={periodDate}>
                  <Table.Tr style={{ background: "#f8fafc" }}>
                    <Table.Th colSpan={3 + plottedSubtractsDb.length}>
                      <Text size="xs" c="dimmed" fw={600}>
                        Night {formatNightPeriodTitleTimespan(periodDate)}
                      </Text>
                    </Table.Th>
                  </Table.Tr>
                  {periodRows.map((r, i) => (
                    <Table.Tr key={r.id}>
                      <Table.Td>{i + 1}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{new Date(r.ts).toLocaleString()}</Text>
                      </Table.Td>
                      <Table.Td ta="right">
                        {displayNightLamaxDb(lamaxValue(r)!, 0).toFixed(0)}
                      </Table.Td>
                      {plottedSubtractsDb.map((sub) => (
                        <Table.Td key={sub} ta="right">
                          <Text
                            size="sm"
                            c={NIGHT_LAMAX_ADJUSTED_BAR[sub].mantineC}
                          >
                            {displayNightLamaxDb(lamaxValue(r)!, sub).toFixed(0)}
                          </Text>
                        </Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Fragment>
              ))}
            </Table.Tbody>
          </Table>
        </>
      )}
      <Text size="xs" c="dimmed" mt="xs">
        Each chart is one statutory night (23:00–07:00 local, matching the daily summary). The
        time axis is limited to that window only (no daytime segment).
        {nightInternalRef === "internal45" &&
          ` Internal LAmax ${INTERNAL_LAMAX_REFERENCE_DB} dB is a horizontal line on the LAmax axis; graphs 1–2 show the same level across each night segment.`}
        {plottedSubtractsDb.includes(LAMAX_LEVEL_SUBTRACT_15_DB) &&
          " Teal line: LAmax −15 dB (rounded up), over measured LAmax bars."}
        {plottedSubtractsDb.includes(LAMAX_LEVEL_SUBTRACT_30_DB) &&
          " Yellow line: LAmax −30 dB (rounded up), over measured LAmax bars."}
        {showGroupedAdjusted &&
          " Matching columns appear in the table below when overlays are enabled."}
        {aligned &&
          ` Night LAmax omits intervals with wind speed above ${WEATHER_DISCOUNT.windSpeedMs} m/s or rainfall greater than 0 mm (same basis as the night-time LAFmax column in the daily summary).`}
      </Text>
    </>
  );
}
