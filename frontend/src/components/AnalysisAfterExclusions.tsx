import { Badge, Divider, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useMemo } from "react";

import type {
  AcousticStats,
  NoiseReadingOut,
  PeriodStatsOut,
  WeatherReadingOut,
} from "../types/api";
import {
  WEATHER_DISCOUNT,
  isWeatherDiscountInterval,
  rainRunDiscountFlags,
} from "./chartTheme";
import { ANALYSIS_CHART_PLOT_HEIGHT } from "./AnalysisChartsGrid";
import DailySummaryTable from "./DailySummaryTable";
import La90DayNightChart from "./La90DayNightChart";
import StatsPanel from "./StatsPanel";

type Props = {
  stats: AcousticStats;
  dailySummary: PeriodStatsOut[];
  readings: NoiseReadingOut[];
  weatherAligned: WeatherReadingOut[];
  locationLabel: string;
  onToggleReading: (reading: NoiseReadingOut) => void;
};

type ExclusionBreakdown = {
  total: number;
  included: number;
  manualExcluded: number;
  weatherExcluded: number;
};

function countExclusionBreakdown(
  readings: NoiseReadingOut[],
  weatherAligned: WeatherReadingOut[],
): ExclusionBreakdown {
  const aligned =
    weatherAligned.length === readings.length && readings.length > 0;
  const rainFlags = aligned ? rainRunDiscountFlags(weatherAligned) : [];

  let included = 0;
  let manualExcluded = 0;
  let weatherExcluded = 0;

  readings.forEach((reading, i) => {
    const weather = aligned ? weatherAligned[i] : undefined;
    const rainRun = Boolean(rainFlags[i]);
    if (reading.excluded) {
      manualExcluded += 1;
      return;
    }
    if (isWeatherDiscountInterval(weather, rainRun)) {
      weatherExcluded += 1;
      return;
    }
    included += 1;
  });

  return {
    total: readings.length,
    included,
    manualExcluded,
    weatherExcluded,
  };
}

export default function AnalysisAfterExclusions({
  stats,
  dailySummary,
  readings,
  weatherAligned,
  locationLabel,
  onToggleReading,
}: Props) {
  const breakdown = useMemo(
    () => countExclusionBreakdown(readings, weatherAligned),
    [readings, weatherAligned],
  );

  const excludedTotal = breakdown.manualExcluded + breakdown.weatherExcluded;

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="md">
        <div>
          <Title order={5}>Analysis summary (after exclusions)</Title>
          <Text size="xs" c="dimmed" mt={4}>
            Overall and daily statistics using only included intervals. Manual
            exclusions and weather-discounted intervals (wind ≥{" "}
            {WEATHER_DISCOUNT.windSpeedMs} m/s or rain {">"}{" "}
            {WEATHER_DISCOUNT.rainfallMm} mm in{" "}
            {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals)
            are omitted.
          </Text>
        </div>

        <Group gap="xs">
          <Badge variant="light" color="green">
            {breakdown.included} included
          </Badge>
          <Badge variant="light" color="gray">
            {excludedTotal} excluded
          </Badge>
          {breakdown.manualExcluded > 0 ? (
            <Badge variant="light" color="orange">
              {breakdown.manualExcluded} manual
            </Badge>
          ) : null}
          {breakdown.weatherExcluded > 0 ? (
            <Badge variant="light" color="cyan">
              {breakdown.weatherExcluded} weather
            </Badge>
          ) : null}
          <Text size="xs" c="dimmed">
            of {breakdown.total} readings
          </Text>
        </Group>

        <StatsPanel stats={stats} />

        <DailySummaryTable rows={dailySummary} embedded />

        <Divider label="LA90 and LAeq statistical analysis" labelPosition="center" />

        <div
          data-export-section="Noise (after exclusions)"
          data-export-section-order="6"
        >
          <La90DayNightChart
            readings={readings}
            weatherAligned={weatherAligned}
            chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
            plotExportBasename={`${locationLabel}-after-exclusions-la90`}
            exclusionMode="full"
            variant="afterExclusions"
            showExcludedBlock={false}
            onTogglePoint={onToggleReading}
          />
        </div>
      </Stack>
    </Paper>
  );
}
