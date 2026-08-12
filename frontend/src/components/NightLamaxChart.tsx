import { Button, Group, Stack, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFileSpreadsheet, IconFileTypeDoc } from "@tabler/icons-react";
import { Fragment, forwardRef, useCallback, useImperativeHandle } from "react";
import { Plot } from "../plotly";
import type { Data, Layout } from "plotly.js-dist-min";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";
import {
  CHART_FONT,
  CHART_SURFACE,
  INTERNAL_LAMAX_REFERENCE_DB,
  INTERNAL_LAMAX_REFERENCE_LINE,
  MCL_BRAND,
  NIGHT_LAMAX_MEASURED_BAR_FILL,
  NOISE_COLORS,
  NOISE_CHART_X_HOURLY_DTICK_MS,
  NOISE_Y_AXIS_FLOOR_DB,
  NOISE_Y_AXIS_HEADROOM_DB,
  WEATHER_DISCOUNT,
  baseLayout,
  formatLoggerTimestamp,
  isNightTimeLocal,
  loggerIsoFromMs,
  loggerIsoFromTs,
  loggerMsFromTs,
  isWeatherDiscountInterval,
  rainRunDiscountFlags,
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

export type NightLamaxChartHandle = {
  getTableExportInput: () => NightLamaxTableExportInput | null;
};

function lamaxValue(r: NoiseReadingOut): number | null {
  const v = r.lmax;
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

/**
 * LAmax shown on charts / table / exports: subtract a fixed correction from the raw level,
 * then round to the nearest whole dB.
 */
function displayNightLamaxDb(rawDb: number, subtractDb: number): number {
  return Math.round(rawDb - subtractDb);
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

/** Night span from 23:00 start date to 07:00 next calendar date (07:00:00 is daytime). */
function formatNightPeriodTitleTimespan(periodDateYmd: string): string {
  const morningDate = addCalendarDaysYmd(periodDateYmd, 1);
  return `${formatSummaryDate(periodDateYmd)} 23:00 hrs – ${formatSummaryDate(morningDate)} 07:00 hrs`;
}

/** Bar thickness on the date axis (ms), from typical spacing between samples. */
function barWidthMsFromTimestamps(sortedIsoStrings: string[]): number {
  const times = sortedIsoStrings
    .map((s) => loggerMsFromTs(s))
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

/** Night LAmax bars: cap width so the 06:00–07:00 hour is not clipped on the x-axis. */
function nightLamaxBarWidthMsFromTimestamps(sortedIsoStrings: string[]): number {
  const NIGHT_LAMAX_BAR_MAX_WIDTH_MS = 22 * 60 * 1000;
  return Math.min(
    barWidthMsFromTimestamps(sortedIsoStrings),
    NIGHT_LAMAX_BAR_MAX_WIDTH_MS,
  );
}

const LAMAX_LEVEL_SUBTRACT_15_DB = 15;
const LAMAX_LEVEL_SUBTRACT_30_DB = 30;
const NIGHT_LAMAX_TOP_OCCURRENCES = 15;

/** Line/markers styling for LAmax −15 / −30 overlays (distinct from per-night LAmax bar fills). */
const NIGHT_LAMAX_ADJUSTED_BAR: Record<
  NightLamaxDualAdjustDb,
  { fill: string; lineDefault: string; mantineC: string }
> = {
  15: {
    fill: MCL_BRAND.tealDark,
    lineDefault: "rgba(10, 120, 137, 0.55)",
    mantineC: "teal.7",
  },
  30: {
    fill: MCL_BRAND.accentGold,
    lineDefault: "rgba(196, 147, 42, 0.52)",
    mantineC: "yellow.8",
  },
};

/** Left padding before the earliest plotted sample (not earlier than chart x-axis start). */
const NIGHT_CHART_X_PADDING_BEFORE_FIRST_MS = 30 * 60 * 1000;

/** LAmax chart x-axis starts 22:45 on the night start date (data window remains 23:00–07:00). */
const NIGHT_CHART_X_AXIS_START_HOUR = 22;
const NIGHT_CHART_X_AXIS_START_MINUTE = 45;

/** Night LAmax x-axis [22:45 start day, 07:00 next day) as epoch ms. */
function nightPeriodXAxisRangeMs(periodDateYmd: string): [number, number] | null {
  const [yStr, mStr, dStr] = periodDateYmd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!yStr || !mStr || !dStr || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return null;
  }
  const start = new Date(
    y,
    m - 1,
    d,
    NIGHT_CHART_X_AXIS_START_HOUR,
    NIGHT_CHART_X_AXIS_START_MINUTE,
    0,
    0,
  );
  const end = new Date(y, m - 1, d + 1, 7, 0, 0, 0);
  return [start.getTime(), end.getTime()];
}

/** X-axis range: 22:45 through 07:00 next morning only (no pad past 07:00). */
function nightPeriodXAxisRangeWithLeadingPad(
  periodDateYmd: string,
  dataTimesMs: number[],
): [number, number] | null {
  const statutory = nightPeriodXAxisRangeMs(periodDateYmd);
  if (!statutory) return null;
  const [statStart, statEnd] = statutory;
  const valid = dataTimesMs.filter((t) => !Number.isNaN(t));
  const rangeEnd = statEnd;
  if (valid.length === 0) return [statStart, rangeEnd];
  const tMin = Math.min(...valid);
  const rangeStart = Math.max(
    statStart,
    tMin - NIGHT_CHART_X_PADDING_BEFORE_FIRST_MS,
  );
  return [rangeStart, rangeEnd];
}

/** Peak displayed LAmax on a night chart (bars, overlays, excluded markers). */
function peakDisplayedNightLamaxDb(
  ppts: { lamaxRawDb: number }[],
  subtractsDb: NightLamaxDualAdjustDb[],
  excludedDisplayedDb: number[],
): number | null {
  let peak: number | null = null;
  const consider = (y: number) => {
    peak = peak === null ? y : Math.max(peak, y);
  };
  for (const p of ppts) {
    consider(displayNightLamaxDb(p.lamaxRawDb, 0));
    for (const sub of subtractsDb) {
      consider(displayNightLamaxDb(p.lamaxRawDb, sub));
    }
  }
  for (const y of excludedDisplayedDb) {
    consider(y);
  }
  return peak;
}

/** Fallback level for excluded markers when LAmax is missing. */
function excludedPlotY(r: NoiseReadingOut): number | null {
  const m = lamaxValue(r);
  if (m !== null) return m;
  const db = r.db_level;
  return typeof db === "number" && !Number.isNaN(db) ? db : null;
}

export default forwardRef<NightLamaxChartHandle, Props>(function NightLamaxChart(
  {
    readings,
    weatherAligned,
    onTogglePoint,
    chartHeight = 420,
    exportFileBase,
  },
  ref,
) {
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
  const rainFlags = aligned ? rainRunDiscountFlags(weatherAligned) : [];

  /** −15 / −30 overlays only when every chart-eligible night row has LAmax (omitting windy/rainy intervals). */
  const suppressAdjustedDueToMissingLamax = readings.some((r, i) => {
    if (!isNightTimeLocal(r.ts) || r.excluded) return false;
    const w = aligned ? weatherAligned?.[i] : undefined;
    if (isWeatherDiscountInterval(w, Boolean(rainFlags[i]))) return false;
    return lamaxValue(r) === null;
  });
  const plottedSubtractsDb: NightLamaxDualAdjustDb[] = suppressAdjustedDueToMissingLamax
    ? []
    : activeSubtractsDb;
  const showGroupedAdjusted = plottedSubtractsDb.length > 0;

  // Plot every night LAmax — weather discount applies to the peak/table analysis only.
  type Pt = {
    /** Plotly x (logger wall clock, no `Z`). */
    xIso: string;
    ts: string;
    lamaxRawDb: number;
    customdata: string;
    periodDate: string;
  };
  const pts: Pt[] = [];
  readings.forEach((r) => {
    if (!isNightTimeLocal(r.ts) || r.excluded) return;
    const rawDb = lamaxValue(r);
    if (rawDb === null) return;
    const periodDate = nightPeriodLabelDateLocal(r.ts);
    if (!periodDate) return;
    const xIso = loggerIsoFromTs(r.ts);
    if (!xIso) return;
    pts.push({
      xIso,
      ts: r.ts,
      lamaxRawDb: rawDb,
      customdata: r.id,
      periodDate,
    });
  });
  pts.sort((a, b) => a.xIso.localeCompare(b.xIso));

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
    if (isWeatherDiscountInterval(w, Boolean(rainFlags[i]))) return false;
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
  const nightPeriodTopRanked = [...byNightPeriod.keys()]
    .sort()
    .map((periodDate) => ({
      periodDate,
      readings: [...(byNightPeriod.get(periodDate) ?? [])]
        .sort((a, b) => lamaxValue(b)! - lamaxValue(a)!)
        .slice(0, NIGHT_LAMAX_TOP_OCCURRENCES),
    }))
    .filter((s) => s.readings.length > 0);

  const duplicateNoteByReadingId = new Map<string, string>();
  for (const rows of byNightPeriod.values()) {
    const countByDisplayedLamax = new Map<number, number>();
    for (const row of rows) {
      const measured = displayNightLamaxDb(lamaxValue(row)!, 0);
      countByDisplayedLamax.set(
        measured,
        (countByDisplayedLamax.get(measured) ?? 0) + 1,
      );
    }
    for (const row of rows) {
      const measured = displayNightLamaxDb(lamaxValue(row)!, 0);
      const duplicateCount = countByDisplayedLamax.get(measured) ?? 1;
      if (duplicateCount > 1) {
        duplicateNoteByReadingId.set(
          row.id,
          `${duplicateCount} occurrences at ${measured} dB`,
        );
      }
    }
  }

  const buildNightLamaxExportInput = (): NightLamaxTableExportInput => {
    const subs = plottedSubtractsDb;
    return {
      adjustSubtractsDb: subs,
      overallPeak: overallPeakReadings.map((r) => {
        const raw = lamaxValue(r)!;
        return {
          timestampDisplay: formatLoggerTimestamp(r.ts),
          lamaxDb: displayNightLamaxDb(raw, 0).toFixed(0),
          lamaxAdjustedDb: subs.map((s) =>
            displayNightLamaxDb(raw, s).toFixed(0),
          ),
        };
      }),
      nights: nightPeriodTopRanked.map(({ periodDate, readings: nr }) => ({
        periodTitle: formatNightPeriodTitleTimespan(periodDate),
        rows: nr.map((row, i) => {
          const raw = lamaxValue(row)!;
          return {
            rank: i + 1,
            timestampDisplay: formatLoggerTimestamp(row.ts),
            lamaxDb: displayNightLamaxDb(raw, 0).toFixed(0),
            occurrenceNote: duplicateNoteByReadingId.get(row.id) ?? "",
            lamaxAdjustedDb: subs.map((s) =>
              displayNightLamaxDb(raw, s).toFixed(0),
            ),
          };
        }),
      })),
    };
  };

  const getTableExportInput = useCallback((): NightLamaxTableExportInput | null => {
    if (pts.length === 0 && excludedPts.length === 0) return null;
    return buildNightLamaxExportInput();
  }, [
    pts.length,
    excludedPts.length,
    plottedSubtractsDb,
    overallPeakReadings,
    nightPeriodTopRanked,
    duplicateNoteByReadingId,
  ]);

  useImperativeHandle(ref, () => ({ getTableExportInput }), [getTableExportInput]);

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
    yAxisPeakDb: number | null,
  ): Partial<Layout> => {
    const layout = baseLayout();
    if (!layout) return {};
    // Horizontal legend under the x-axis title: reserve enough bottom margin so Plotly’s
    // axis title (with automargin off) and the legend don’t share the same band.
    layout.margin = { ...(layout.margin ?? {}), t: 32, r: 72, b: 204, l: 86 };
    if (layout.legend && typeof layout.legend === "object" && !Array.isArray(layout.legend)) {
      layout.legend = {
        ...layout.legend,
        orientation: "h",
        x: 0.5,
        xanchor: "center",
        y: -0.32,
        yanchor: "top",
        xref: "paper",
        yref: "paper",
      };
    }
    layout.bargap = 0.14;
    layout.bargroupgap = 0.06;
    if (layout.yaxis && typeof layout.yaxis === "object" && !Array.isArray(layout.yaxis)) {
      layout.yaxis = {
        ...layout.yaxis,
        title: {
          text: "LAmax (dB re 2\u00d710\u207b\u2075 Pa)",
          font: { ...CHART_FONT, size: 13 },
          standoff: 12,
        },
        gridcolor: CHART_SURFACE.gridMajor,
        minor: {
          dtick: 5,
          showgrid: true,
          gridcolor: CHART_SURFACE.gridMinor,
          gridwidth: 1,
        },
      };
      if (yAxisPeakDb !== null) {
        const yMin =
          Array.isArray(layout.yaxis.range) && layout.yaxis.range.length >= 1
            ? Number(layout.yaxis.range[0])
            : NOISE_Y_AXIS_FLOOR_DB;
        layout.yaxis = {
          ...layout.yaxis,
          range: [yMin, yAxisPeakDb + NOISE_Y_AXIS_HEADROOM_DB],
          autorange: false,
        };
      }
    }
    const rangeMs = nightPeriodXAxisRangeWithLeadingPad(periodDate, dataTimesMs);
    if (layout.xaxis && typeof layout.xaxis === "object" && !Array.isArray(layout.xaxis)) {
      layout.xaxis = {
        ...layout.xaxis,
        title: {
          text: "Time (hrs)",
          font: { ...CHART_FONT, size: 13 },
          standoff: 10,
        },
        automargin: false,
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
            x0: loggerIsoFromMs(rangeMs[0]),
            x1: loggerIsoFromMs(rangeMs[1]),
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
            x0: loggerIsoFromMs(rangeMs[0]),
            x1: loggerIsoFromMs(rangeMs[1]),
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
            x: loggerIsoFromMs(rangeMs[1]),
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

  if (pts.length === 0 && excludedPts.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No night-time LAmax samples in the statutory night band (23:00–07:00 local;
        07:00:00 is daytime) with level data for this location.
      </Text>
    );
  }

  return (
    <>
      <Stack gap="lg" w="100%">
          {periodOrder.map((periodDate) => {
          const ppts = pts.filter((p) => p.periodDate === periodDate);
          const periodExcluded = excludedPts.filter(
            ({ r }) => nightPeriodLabelDateLocal(r.ts) === periodDate,
          );
          const dataTimestampsIso = [
            ...ppts.map((p) => p.ts),
            ...periodExcluded.map(({ r }) => r.ts),
          ];
          const dataTimesMs = [
            ...ppts.map((p) => loggerMsFromTs(p.ts)),
            ...periodExcluded.map(({ r }) => loggerMsFromTs(r.ts)),
          ].filter((t) => !Number.isNaN(t));
          const barWidthMs =
            nightLamaxBarWidthMsFromTimestamps(dataTimestampsIso);
          const peakDisplayed = peakDisplayedNightLamaxDb(
            ppts,
            plottedSubtractsDb,
            periodExcluded.map(({ y }) => y),
          );
          const layout = layoutForPeriod(
            periodDate,
            dataTimesMs,
            nightInternalRef,
            peakDisplayed,
          );

          const periodTraces: Data[] = [];
          if (ppts.length > 0) {
            const barWidthMs = nightLamaxBarWidthMsFromTimestamps(
              ppts.map((p) => p.ts),
            );
            periodTraces.push({
              type: "bar",
              name: showGroupedAdjusted ? "Measured LAmax" : "LAmax",
              x: ppts.map((p) => p.xIso),
              y: ppts.map((p) => displayNightLamaxDb(p.lamaxRawDb, 0)),
              customdata: ppts.map((p) => p.customdata),
              width: barWidthMs,
              opacity: 0.96,
              marker: {
                color: NIGHT_LAMAX_MEASURED_BAR_FILL,
                line: {
                  width: 1.15,
                  color: MCL_BRAND.strokeSubtle,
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
                x: ppts.map((p) => p.xIso),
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
              x: periodExcluded.map(({ r }) => loggerIsoFromTs(r.ts) ?? r.ts),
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
          if (!layout.showlegend && layout.margin && typeof layout.margin === "object") {
            layout.margin = { ...layout.margin, r: 72, b: 100 };
          }

          const nightCaption = `Night ${formatNightPeriodTitleTimespan(periodDate)}`;

          return (
            <Stack key={periodDate} gap="xs">
              <Text fw={600} size="sm">
                {nightCaption}
              </Text>
              <div data-export-caption={nightCaption}>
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
              </div>
            </Stack>
          );
        })}
      </Stack>
      {suppressAdjustedDueToMissingLamax && activeSubtractsDb.length > 0 ? (
        <Text size="xs" c="orange.8" mt="sm">
          {`Some chart-eligible night-time readings have no LAmax value. LAmax −15 / −30 overlays (and matching table/export columns) stay off until every such row includes LAmax (intervals omitted for wind ${WEATHER_DISCOUNT.windSpeedMs} m/s or greater, or rain > ${WEATHER_DISCOUNT.rainfallMm} mm in ${WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals, do not count).`}
        </Text>
      ) : null}
      {nightPeriodTopRanked.length > 0 && (
        <>
          <Group justify="space-between" align="flex-end" wrap="wrap" mt="md">
            <Text size="sm" fw={600}>
              Top {NIGHT_LAMAX_TOP_OCCURRENCES} highest LAmax per statutory night (23:00–07:00 local)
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
                <Table.Th>Occurrence note</Table.Th>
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
                      background: MCL_BRAND.highlightGold,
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
                        {formatLoggerTimestamp(r.ts)}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm" fw={600}>
                        {displayNightLamaxDb(lamaxValue(r)!, 0).toFixed(0)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" c="dimmed">
                        {duplicateNoteByReadingId.get(r.id) ?? ""}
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
              {nightPeriodTopRanked.map(({ periodDate, readings: periodRows }) => (
                <Fragment key={periodDate}>
                  <Table.Tr style={{ background: MCL_BRAND.surfaceTint }}>
                    <Table.Th colSpan={4 + plottedSubtractsDb.length}>
                      <Text size="xs" c="dimmed" fw={600}>
                        Night {formatNightPeriodTitleTimespan(periodDate)}
                      </Text>
                    </Table.Th>
                  </Table.Tr>
                  {periodRows.map((r, i) => (
                    <Table.Tr key={r.id}>
                      <Table.Td>{i + 1}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{formatLoggerTimestamp(r.ts)}</Text>
                      </Table.Td>
                      <Table.Td ta="right">
                        {displayNightLamaxDb(lamaxValue(r)!, 0).toFixed(0)}
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed">
                          {duplicateNoteByReadingId.get(r.id) ?? ""}
                        </Text>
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
        Each chart is one statutory night (23:00–07:00 local; 07:00:00 is daytime —
        matching the daily summary). The time axis runs 22:45–07:00 on each night chart (no
        daytime segment).
        {nightInternalRef === "internal45" &&
          ` Internal LAmax ${INTERNAL_LAMAX_REFERENCE_DB} dB is a horizontal line on the LAmax axis; graphs 1–2 show the same level across each night segment.`}
        {plottedSubtractsDb.includes(LAMAX_LEVEL_SUBTRACT_15_DB) &&
          " Dark-teal line: LAmax −15 dB (nearest whole dB), over measured LAmax bars."}
        {plottedSubtractsDb.includes(LAMAX_LEVEL_SUBTRACT_30_DB) &&
          " Gold line: LAmax −30 dB (nearest whole dB), over measured LAmax bars."}
        {showGroupedAdjusted &&
          " Matching columns appear in the table below when overlays are enabled."}
        {aligned &&
          ` Charts show all night LAmax samples. Peak rankings and the night-time LAFmax daily-summary column omit intervals with wind speed ${WEATHER_DISCOUNT.windSpeedMs} m/s or greater, or rainfall greater than ${WEATHER_DISCOUNT.rainfallMm} mm in ${WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals.`}
      </Text>
    </>
  );
});
