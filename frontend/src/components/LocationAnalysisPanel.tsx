import {
  Alert,
  Button,
  Card,
  Group,
  Loader,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconAlertTriangle, IconFileSpreadsheet, IconFileTypeDoc, IconPhoto } from "@tabler/icons-react";
import { useMemo, useRef, useState } from "react";

import AnalysisAfterExclusions from "./AnalysisAfterExclusions";
import AnalysisChartsGrid, {
  ANALYSIS_CHART_PLOT_HEIGHT,
} from "./AnalysisChartsGrid";
import La90DayNightChart from "./La90DayNightChart";
import NightLamaxChart, { type NightLamaxChartHandle } from "./NightLamaxChart";
import NoiseChart from "./NoiseChart";
import NoiseWeatherChart from "./NoiseWeatherChart";
import ReadingsTable from "./ReadingsTable";
import WindRainChart from "./WindRainChart";
import { WEATHER_DISCOUNT } from "./chartTheme";
import { loggerMsFromTs } from "./chartTheme";
import type { NoiseMetricFilterId } from "./noiseSeries";
import type { LocationData, NoiseReadingOut } from "../types/api";
import { downloadAllAnalysisTables } from "../utils/exportAllAnalysisTables";
import { downloadAnalysisChartsPngZip } from "../utils/downloadChartPngs";
import { downloadAnalysisChartsWord } from "../utils/exportAnalysisChartsWord";
import { collectAnalysisChartExports } from "../utils/collectAnalysisChartExports";
import { slugifyFileBase } from "../utils/exportNightLamaxTable";

type Props = {
  locationLabel: string;
  projectName: string;
  data: LocationData | undefined;
  isLoading: boolean;
  error: Error | null;
  chart1Hidden: NoiseMetricFilterId[];
  chart2Hidden: NoiseMetricFilterId[];
  onToggleReading: (reading: NoiseReadingOut) => void;
  onExcludeRange: (readings: NoiseReadingOut[]) => Promise<number>;
};

type RangeRow = {
  id: string;
  start: string;
  end: string;
};

const MAX_RANGE_ROWS = 50;

function makeRangeRow(seed: number): RangeRow {
  return { id: `range-${Date.now()}-${seed}`, start: "", end: "" };
}

function splitCsvLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t");
  if (line.includes(";")) return line.split(";");
  return line.split(",");
}

function normalizeDatetimeInput(value: string): string {
  const v = value.trim();
  if (!v) return "";
  return v.replace(" ", "T").slice(0, 16);
}

/** Parse datetime-local as logger wall-clock ms (avoids UTC/local Date ambiguities). */
function rangeBoundMs(value: string, bound: "start" | "end"): number {
  const normalized = normalizeDatetimeInput(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) return NaN;
  // Start = beginning of selected minute; end = inclusive through that minute.
  const withSecs = bound === "start" ? `${normalized}:00` : `${normalized}:59`;
  return loggerMsFromTs(withSecs);
}

const EMPTY_NOISE: NoiseReadingOut[] = [];

export default function LocationAnalysisPanel({
  locationLabel,
  projectName,
  data,
  isLoading,
  error,
  chart1Hidden,
  chart2Hidden,
  onToggleReading,
  onExcludeRange,
}: Props) {
  const exportRootRef = useRef<HTMLDivElement>(null);
  const nightLamaxRef = useRef<NightLamaxChartHandle>(null);
  const [exportingTables, setExportingTables] = useState(false);
  const [exportingChartsPng, setExportingChartsPng] = useState(false);
  const [exportingChartsWord, setExportingChartsWord] = useState(false);
  const [rangeRows, setRangeRows] = useState<RangeRow[]>([makeRangeRow(0)]);
  const [csvRanges, setCsvRanges] = useState("");
  const [applyingRange, setApplyingRange] = useState(false);

  const noiseReadings = data?.noise ?? EMPTY_NOISE;

  const rowSummaries = useMemo(() => {
    return rangeRows.map((row) => {
      const startMs = rangeBoundMs(row.start, "start");
      const endMs = rangeBoundMs(row.end, "end");
      const complete = Boolean(row.start && row.end);
      const valid =
        complete &&
        Number.isFinite(startMs) &&
        Number.isFinite(endMs) &&
        endMs >= startMs;
      const matches = !valid
        ? 0
        : noiseReadings.reduce((count, reading) => {
            const tsMs = loggerMsFromTs(reading.ts);
            return Number.isFinite(tsMs) && tsMs >= startMs && tsMs <= endMs
              ? count + 1
              : count;
          }, 0);
      return { ...row, complete, valid, matches, startMs, endMs };
    });
  }, [noiseReadings, rangeRows]);

  const combinedTargets = useMemo(() => {
    const validRows = rowSummaries.filter((r) => r.valid);
    if (validRows.length === 0) return [];
    const unique = new Map<string, NoiseReadingOut>();
    for (const reading of noiseReadings) {
      const tsMs = loggerMsFromTs(reading.ts);
      if (!Number.isFinite(tsMs)) continue;
      const hit = validRows.some((r) => tsMs >= r.startMs && tsMs <= r.endMs);
      if (hit) unique.set(reading.id, reading);
    }
    return [...unique.values()];
  }, [noiseReadings, rowSummaries]);

  if (isLoading) return <Loader />;
  if (error)
    return (
      <Alert color="red" icon={<IconAlertTriangle />}>
        {error.message}
      </Alert>
    );
  if (!data) return null;

  const exportFileBase = slugifyFileBase(
    projectName ? `${projectName}-${locationLabel}` : locationLabel,
  );

  const handleExportAllTables = () => {
    setExportingTables(true);
    try {
      downloadAllAnalysisTables(
        {
          projectName,
          locationLabel,
          stats: data.stats,
          dailySummary: data.daily_summary ?? [],
          readings: data.noise,
          weatherAligned: data.weather_aligned,
          nightLamax: nightLamaxRef.current?.getTableExportInput() ?? null,
        },
        exportFileBase,
      );
      notifications.show({
        title: "Exported",
        message: "All analysis tables saved in one Excel workbook (.xlsx).",
        color: "green",
      });
    } catch (err) {
      notifications.show({
        title: "Table export failed",
        message: err instanceof Error ? err.message : "Unknown error",
        color: "red",
      });
    } finally {
      setExportingTables(false);
    }
  };

  const handleExportChartsPngZip = async () => {
    const root = exportRootRef.current;
    if (!root) {
      notifications.show({
        title: "Export failed",
        message: "Chart area is not ready.",
        color: "red",
      });
      return;
    }

    setExportingChartsPng(true);
    try {
      const count = await downloadAnalysisChartsPngZip(root, exportFileBase);
      notifications.show({
        title: "Downloaded",
        message: `${count} chart${count === 1 ? "" : "s"} saved in one ZIP file (PNG images inside).`,
        color: "green",
      });
    } catch (err) {
      notifications.show({
        title: "PNG export failed",
        message: err instanceof Error ? err.message : "Unknown error",
        color: "red",
      });
    } finally {
      setExportingChartsPng(false);
    }
  };

  const handleExportChartsWord = async () => {
    const root = exportRootRef.current;
    if (!root) {
      notifications.show({
        title: "Export failed",
        message: "Chart area is not ready.",
        color: "red",
      });
      return;
    }

    setExportingChartsWord(true);
    try {
      const sections = await collectAnalysisChartExports(root);
      await downloadAnalysisChartsWord(
        { projectName, locationLabel, sections },
        exportFileBase,
      );
      notifications.show({
        title: "Exported",
        message: "Analysis charts saved as Word document.",
        color: "green",
      });
    } catch (err) {
      notifications.show({
        title: "Word export failed",
        message: err instanceof Error ? err.message : "Unknown error",
        color: "red",
      });
    } finally {
      setExportingChartsWord(false);
    }
  };

  const addRangeRow = () => {
    setRangeRows((prev) => {
      if (prev.length >= MAX_RANGE_ROWS) return prev;
      return [...prev, makeRangeRow(prev.length)];
    });
  };

  const removeRangeRow = (id: string) => {
    setRangeRows((prev) => {
      if (prev.length === 1) return [{ ...prev[0], start: "", end: "" }];
      return prev.filter((r) => r.id !== id);
    });
  };

  const updateRangeRow = (
    id: string,
    key: "start" | "end",
    value: string,
  ) => {
    setRangeRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [key]: value } : row)),
    );
  };

  const importCsvRanges = () => {
    const lines = csvRanges
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      notifications.show({
        title: "No CSV rows found",
        message: "Paste lines in the form start,end before importing.",
        color: "yellow",
      });
      return;
    }
    const parsed: RangeRow[] = [];
    for (const line of lines) {
      const parts = splitCsvLine(line).map((p) => normalizeDatetimeInput(p));
      if (parts.length < 2 || !parts[0] || !parts[1]) continue;
      parsed.push({
        id: `range-import-${parsed.length}`,
        start: parts[0],
        end: parts[1],
      });
      if (parsed.length >= MAX_RANGE_ROWS) break;
    }
    if (parsed.length === 0) {
      notifications.show({
        title: "Import failed",
        message:
          "No valid ranges found. Use one row per line: start,end (or tab/semicolon).",
        color: "yellow",
      });
      return;
    }
    setRangeRows(parsed);
    notifications.show({
      title: "Ranges imported",
      message: `${parsed.length} range${parsed.length === 1 ? "" : "s"} loaded.`,
      color: "green",
    });
  };

  const handleExcludeRange = async () => {
    const hasAnyComplete = rowSummaries.some((r) => r.complete);
    if (!hasAnyComplete) {
      notifications.show({
        title: "Add at least one period",
        message: "Set a start and end date/time in at least one row.",
        color: "yellow",
      });
      return;
    }
    const invalidRows = rowSummaries.filter((r) => r.complete && !r.valid).length;
    if (invalidRows > 0) {
      notifications.show({
        title: "Fix invalid rows",
        message: `${invalidRows} row${invalidRows === 1 ? "" : "s"} have invalid start/end values.`,
        color: "yellow",
      });
      return;
    }
    if (combinedTargets.length === 0) {
      notifications.show({
        title: "No readings in range",
        message: "No readings match the selected time periods.",
        color: "yellow",
      });
      return;
    }

    setApplyingRange(true);
    try {
      const updated = await onExcludeRange(combinedTargets);
      notifications.show({
        title: "Period exclusion applied",
        message:
          updated > 0
            ? `${updated} reading${updated === 1 ? "" : "s"} excluded from analysis.`
            : "All matching readings were already excluded.",
        color: "green",
      });
    } catch {
      // Error notification is handled by the parent mutation.
    } finally {
      setApplyingRange(false);
    }
  };

  return (
    <Stack gap="md">
      <Card withBorder radius="md" p="md">
        <Stack gap="sm">
          <Text fw={600}>Export graphs and tables</Text>
          <Text size="sm" c="dimmed">
            Downloads include all chart sections (including LA90/LAeq after period
            exclusions) and the full Excel workbook with statistical and daily summary
            tables.
          </Text>
          <Group justify="flex-start" wrap="wrap">
            <Button
              size="sm"
              variant="light"
              leftSection={<IconPhoto size={18} />}
              loading={exportingChartsPng}
              onClick={() => void handleExportChartsPngZip()}
            >
              Download all charts (ZIP)
            </Button>
            <Button
              size="sm"
              variant="light"
              leftSection={<IconFileTypeDoc size={18} />}
              loading={exportingChartsWord}
              onClick={() => void handleExportChartsWord()}
            >
              Export all charts to Word
            </Button>
            <Button
              size="sm"
              variant="light"
              leftSection={<IconFileSpreadsheet size={18} />}
              loading={exportingTables}
              onClick={handleExportAllTables}
            >
              Export all tables (Excel)
            </Button>
          </Group>
        </Stack>
      </Card>

      <div ref={exportRootRef}>
      <AnalysisChartsGrid
        locationLabel={locationLabel}
        noiseOnlyPlot={
          <NoiseChart
            readings={data.noise}
            weatherAligned={data.weather_aligned}
            hiddenMetrics={chart1Hidden}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            plotExportBasename={`${locationLabel}-graph1-noise`}
            onTogglePoint={onToggleReading}
          />
        }
        noiseWeatherPlot={
          <NoiseWeatherChart
            noise={data.noise}
            weather={data.weather_aligned}
            hiddenMetrics={chart2Hidden}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            plotExportBasename={`${locationLabel}-graph2-noise-weather`}
            onTogglePoint={onToggleReading}
          />
        }
        windRainPlot={
          <WindRainChart
            weather={data.weather_aligned}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            plotExportBasename={`${locationLabel}-graph3-wind-rain`}
          />
        }
        la90DayNightPlot={
          <La90DayNightChart
            readings={data.noise}
            weatherAligned={data.weather_aligned}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            plotExportBasename={`${locationLabel}-graph4-la90`}
            exclusionMode="weatherOnly"
            onTogglePoint={onToggleReading}
          />
        }
        nightLamaxPlot={
          <NightLamaxChart
            ref={nightLamaxRef}
            readings={data.noise}
            weatherAligned={data.weather_aligned}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            exportFileBase={locationLabel}
            onTogglePoint={onToggleReading}
          />
        }
      />

      <Card withBorder radius="md" p="md">
        <Stack gap="sm">
          <Text fw={600}>Exclude by date/time</Text>
          <Text size="sm" c="dimmed">
            Add up to 50 time periods to exclude from analysis. Ranges are inclusive.
          </Text>
          <Group justify="space-between" align="center">
            <Text size="xs" c="dimmed">
              Time-period entries: {rangeRows.length} / {MAX_RANGE_ROWS}
            </Text>
            <Button
              size="xs"
              variant="default"
              onClick={addRangeRow}
              disabled={rangeRows.length >= MAX_RANGE_ROWS}
            >
              Add period
            </Button>
          </Group>
          {rowSummaries.map((row, idx) => (
            <Group key={row.id} grow align="end">
              <TextInput
                label={`Start ${idx + 1}`}
                type="datetime-local"
                value={row.start}
                onChange={(e) =>
                  updateRangeRow(row.id, "start", normalizeDatetimeInput(e.currentTarget.value))
                }
              />
              <TextInput
                label={`End ${idx + 1}`}
                type="datetime-local"
                value={row.end}
                onChange={(e) =>
                  updateRangeRow(row.id, "end", normalizeDatetimeInput(e.currentTarget.value))
                }
                error={row.complete && !row.valid ? "End must be after start" : undefined}
              />
              <Button
                size="xs"
                variant="subtle"
                color="red"
                onClick={() => removeRangeRow(row.id)}
              >
                Remove
              </Button>
            </Group>
          ))}
          <Text size="xs" c="dimmed">
            Matching readings across all valid periods: {combinedTargets.length}
          </Text>
          <Textarea
            label="CSV paste/import"
            description="One line per period: start,end (or tab / semicolon). Example: 2026-07-09T23:00,2026-07-10T07:00"
            placeholder="2026-07-09T23:00,2026-07-10T07:00"
            minRows={3}
            value={csvRanges}
            onChange={(e) => setCsvRanges(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button size="xs" variant="default" onClick={importCsvRanges}>
              Import CSV ranges
            </Button>
          </Group>
          <Group justify="space-between" align="center">
            <Button
              size="xs"
              variant="light"
              onClick={handleExcludeRange}
              loading={applyingRange}
            >
              Exclude all periods from analysis
            </Button>
          </Group>
        </Stack>
      </Card>

      <AnalysisAfterExclusions
        stats={data.stats}
        dailySummary={data.daily_summary ?? []}
        readings={data.noise}
        weatherAligned={data.weather_aligned}
        locationLabel={locationLabel}
        onToggleReading={onToggleReading}
      />
      </div>

      <Card withBorder radius="md" p="md">
        <Stack gap="sm">
          <Text fw={600}>Readings</Text>
          <Text size="sm" c="dimmed">
            Tick a row (or click a noise trace on graphs 1, 2, or 4) to exclude a
            reading from the statistics and graphs.             Intervals omitted automatically for wind ≥{" "}
            {WEATHER_DISCOUNT.windSpeedMs} m/s or rain {">"} {WEATHER_DISCOUNT.rainfallMm}{" "}
            mm in {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals
            stay visible here but are left out of analysis.
          </Text>
          <ReadingsTable
            readings={data.noise}
            weatherAligned={data.weather_aligned}
            onToggle={onToggleReading}
          />
        </Stack>
      </Card>
    </Stack>
  );
}
