import { Card, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";

import { WEATHER_DISCOUNT } from "./chartTheme";

/** Plot height for stacked analysis charts (graphs 1–4). */
export const ANALYSIS_CHART_PLOT_HEIGHT = 420;

type Props = {
  locationLabel: string;
  noiseOnlyPlot: ReactNode;
  noiseWeatherPlot: ReactNode;
  windRainPlot: ReactNode;
  nightLamaxPlot: ReactNode;
};

/**
 * Stacks noise-only, noise+weather, wind/rain, and night LAmax plots vertically.
 */
export default function AnalysisChartsGrid({
  locationLabel,
  noiseOnlyPlot,
  noiseWeatherPlot,
  windRainPlot,
  nightLamaxPlot,
}: Props) {
  return (
    <Stack gap="md">
      <div>
        <Text fw={600}>Level traces</Text>
        <Text size="sm" c="dimmed">
          {locationLabel}. Four plots: noise metrics, the same with meteorology, wind and
          rainfall on dedicated axes, then LAmax for night-time only (23:00–07:00 local).
          Use <strong>Output graphs</strong> in the left sidebar (below Saved projects) to hide individual noise metrics on graphs 1 and 2, and to choose
          LAmax display (internal 45 dB line and graph 4 overlays).
        </Text>
      </div>

      <Stack gap="lg">
        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Noise metrics
              </Text>
              <Text size="xs" c="dimmed">
                LAeq, LA10, LA90, LAmax, LAmin (continuous lines). Click the trace to
                exclude a reading.
              </Text>
            </div>
            {noiseOnlyPlot}
          </Stack>
        </Card>

        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Noise + meteorology
              </Text>
              <Text size="xs" c="dimmed">
                Same noise lines with wind speed and rainfall on the right-hand axis.
              </Text>
            </div>
            {noiseWeatherPlot}
          </Stack>
        </Card>

        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Wind and rainfall
              </Text>
              <Text size="xs" c="dimmed">
                Wind speed on the left axis (m/s), rainfall on the right (mm), time on
                the horizontal axis.
              </Text>
            </div>
            {windRainPlot}
          </Stack>
        </Card>

        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Night-time LAmax
              </Text>
              <Text size="xs" c="dimmed">
                LAmax only for samples between 23:00 and 07:00 (local), matching the
                night-time band in the daily summary table. Intervals with wind above{" "}
                {WEATHER_DISCOUNT.windSpeedMs} m/s or rainfall greater than 0 mm are omitted from night LAmax here and from night-time
                LAFmax in the summary. Choose LAmax display options (45 dB line and −15 / −30 overlays) under{" "}
                <strong>Output graphs</strong>
                in the sidebar.
              </Text>
            </div>
            {nightLamaxPlot}
          </Stack>
        </Card>
      </Stack>
    </Stack>
  );
}
