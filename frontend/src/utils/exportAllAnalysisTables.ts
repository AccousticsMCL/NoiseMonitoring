import * as XLSX from "xlsx";

import { triggerDownload } from "./exportDownload";
import {
  nightLamaxTableRowsAoa,
  type NightLamaxTableExportInput,
  slugifyFileBase,
} from "./exportNightLamaxTable";
import { buildLa90AnalysisTableSheets } from "./la90AnalysisTables";
import type {
  AcousticStats,
  NoiseReadingOut,
  PeriodStatsOut,
  WeatherReadingOut,
} from "../types/api";
import {
  formatLoggerTimestamp,
  rainRunDiscountFlags,
  readingAnalysisStatusLabel,
  readingExclusionReason,
} from "../components/chartTheme";

export type AllAnalysisTablesInput = {
  projectName: string;
  locationLabel: string;
  stats: AcousticStats;
  dailySummary: PeriodStatsOut[];
  readings: NoiseReadingOut[];
  weatherAligned: WeatherReadingOut[];
  nightLamax?: NightLamaxTableExportInput | null;
};

function fmtStat(v: number | null | undefined, suffix = ""): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "";
  return `${v.toFixed(1)}${suffix}`;
}

function formatSummaryDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return iso;
}

function overviewSheetAoa(input: AllAnalysisTablesInput): string[][] {
  const { projectName, locationLabel, stats } = input;
  return [
    ["Project", projectName],
    ["Location", locationLabel],
    [],
    ["Metric", "Value"],
    ["LAeq (dB)", fmtStat(stats.laeq)],
    ["LA10 (dB)", fmtStat(stats.la10)],
    ["LA90 (dB)", fmtStat(stats.la90)],
    ["LAFmax (dB)", fmtStat(stats.lmax)],
    ["LAFmin (dB)", fmtStat(stats.lmin)],
    ["Samples included", String(stats.count_included)],
    ["Samples excluded", String(stats.count_excluded)],
  ];
}

function dailySummarySheetAoa(rows: PeriodStatsOut[]): string[][] {
  const showLA10 = rows.some((r) => r.la10 != null);
  const showLmin = rows.some((r) => r.lmin != null);
  const header = ["Period", "Date", "LAeq", "LAF90"];
  if (showLA10) header.push("LA10");
  header.push("LAFmax");
  if (showLmin) header.push("LAFmin");
  header.push("Samples");

  const aoa: string[][] = [header];
  const appendSection = (label: string, items: PeriodStatsOut[]) => {
    if (items.length === 0) return;
    aoa.push([label, ...Array.from({ length: header.length - 1 }, () => "")]);
    for (const r of items) {
      const row = [
        "",
        formatSummaryDate(r.date),
        fmtStat(r.laeq),
        fmtStat(r.la90),
      ];
      if (showLA10) row.push(fmtStat(r.la10));
      row.push(fmtStat(r.lmax));
      if (showLmin) row.push(fmtStat(r.lmin));
      row.push(String(r.count));
      aoa.push(row);
    }
  };

  appendSection(
    "Daytime (07:00-23:00)",
    rows.filter((r) => r.period === "day"),
  );
  appendSection(
    "Night-time (23:00-07:00)",
    rows.filter((r) => r.period === "night"),
  );
  return aoa;
}

function readingsSheetAoa(
  readings: NoiseReadingOut[],
  weatherAligned: WeatherReadingOut[],
): string[][] {
  const aligned =
    weatherAligned.length === readings.length && readings.length > 0;
  const rainFlags = aligned ? rainRunDiscountFlags(weatherAligned) : [];
  const header = [
    "Timestamp",
    "LAeq (dB)",
    "LA90 (dB)",
    "LA10 (dB)",
    "LAFmax (dB)",
    "LAFmin (dB)",
    "Wind (m/s)",
    "Rain (mm)",
    "Status",
    "Exclusion reason",
  ];
  const rows: string[][] = [header];
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i]!;
    const w = aligned ? weatherAligned[i] : undefined;
    const rainRun = Boolean(rainFlags[i]);
    rows.push([
      formatLoggerTimestamp(r.ts),
      r.db_level.toFixed(1),
      fmtStat(r.la90),
      fmtStat(r.la10),
      fmtStat(r.lmax),
      fmtStat(r.lmin),
      w?.wind_speed != null && !Number.isNaN(w.wind_speed)
        ? w.wind_speed.toFixed(1)
        : "",
      w?.rainfall != null && !Number.isNaN(w.rainfall) ? w.rainfall.toFixed(2) : "",
      readingAnalysisStatusLabel(r, w, rainRun),
      readingExclusionReason(r, w, rainRun),
    ]);
  }
  return rows;
}

function appendSheet(wb: XLSX.WorkBook, name: string, aoa: string[][]): void {
  if (aoa.length <= 1 && aoa[0]?.length === 0) return;
  const safeName = name.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), safeName);
}

/** Download all analysis tables for one location as a multi-sheet Excel workbook. */
export function downloadAllAnalysisTables(
  input: AllAnalysisTablesInput,
  fileBase: string,
): void {
  const wb = XLSX.utils.book_new();
  const la90Weather = buildLa90AnalysisTableSheets(
    input.readings,
    input.weatherAligned,
    "weatherOnly",
  );
  const la90AfterExcl = buildLa90AnalysisTableSheets(
    input.readings,
    input.weatherAligned,
    "full",
  );

  appendSheet(wb, "Overview", overviewSheetAoa(input));
  appendSheet(wb, "Daily summary", dailySummarySheetAoa(input.dailySummary));
  appendSheet(wb, "Stat summary weather", la90Weather.statisticalSummary);
  appendSheet(wb, "Period LA90 weather", la90Weather.periodSummary);
  appendSheet(wb, "Intervals weather", la90Weather.intervalValues);
  appendSheet(wb, "Stat summary excl", la90AfterExcl.statisticalSummary);
  appendSheet(wb, "Period LA90 excl", la90AfterExcl.periodSummary);
  appendSheet(wb, "Intervals excl", la90AfterExcl.intervalValues);
  appendSheet(wb, "Excluded readings", la90AfterExcl.excludedReadings);
  appendSheet(
    wb,
    "All readings",
    readingsSheetAoa(input.readings, input.weatherAligned),
  );

  if (input.nightLamax) {
    appendSheet(wb, "Night LAmax", nightLamaxTableRowsAoa(input.nightLamax));
  }

  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const base = slugifyFileBase(fileBase);
  triggerDownload(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${base}-all-tables.xlsx`,
  );
}
