import { Card, Stack, Text } from "@mantine/core";
import { forwardRef, useRef, type ReactNode } from "react";

import { WEATHER_DISCOUNT } from "./chartTheme";

/** Plot height for stacked analysis charts (graphs 1–4). */
export const ANALYSIS_CHART_PLOT_HEIGHT = 420;

type Props = {
  locationLabel: string;
  noiseOnlyPlot: ReactNode;
  noiseWeatherPlot: ReactNode;
  windRainPlot: ReactNode;
  la90DayNightPlot: ReactNode;
  nightLamaxPlot: ReactNode;
};

const exportSectionProps = (title: string, order: number) => ({
  "data-export-section": title,
  "data-export-section-order": String(order),
});

/**
 * Stacks noise-only, noise+weather, wind/rain, and night LAmax plots vertically.
 */
const AnalysisChartsGrid = forwardRef<HTMLDivElement, Props>(function AnalysisChartsGrid(
  {
    locationLabel,
    noiseOnlyPlot,
    noiseWeatherPlot,
    windRainPlot,
    la90DayNightPlot,
    nightLamaxPlot,
  },
  ref,
) {
  const gridRef = useRef<HTMLDivElement>(null);

  const setGridRef = (node: HTMLDivElement | null) => {
    gridRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  return (
    <Stack gap="md" ref={setGridRef}>
      <div>
        <Text fw={600}>Level traces</Text>
        <Text size="sm" c="dimmed">
          {locationLabel}. Six chart sections export together: noise metrics, noise with
          meteorology, wind and rainfall, statistical LA90/LAeq (weather rules only),
          night-time LAmax, and statistical LA90/LAeq after manual period exclusions.
          Use <strong>Export graphs and tables</strong> at the top of this page, or{" "}
          <strong>Output graphs</strong> in the left sidebar to hide metrics on graphs 1
          and 2 and choose LAmax display options.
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
            <div {...exportSectionProps("Noise metrics", 1)}>{noiseOnlyPlot}</div>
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
            <div {...exportSectionProps("Noise + meteorology", 2)}>
              {noiseWeatherPlot}
            </div>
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
            <div
              {...exportSectionProps("Wind and rainfall", 3)}
              data-export-caption="Wind and rainfall"
            >
              {windRainPlot}
            </div>
          </Stack>
        </Card>

        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Noise
              </Text>
              <Text size="xs" c="dimmed">
                Six statistical graphs: LA90 daytime and night-time, measured LAeq daytime
                and night-time, and combined LA90 + LAeq for each period (07:00–23:00 /
                23:00–07:00). Intervals with wind speed{" "}
                {WEATHER_DISCOUNT.windSpeedMs} m/s or greater, or rainfall greater than{" "}
                {WEATHER_DISCOUNT.rainfallMm} mm in{" "}
                {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals are
                omitted, and levels are rounded to the nearest whole dB.
              </Text>
            </div>
            <div {...exportSectionProps("Noise", 4)}>
              {la90DayNightPlot}
            </div>
          </Stack>
        </Card>

        <Card withBorder radius="md" p="md" shadow="xs">
          <Stack gap="sm">
            <div>
              <Text fw={600} size="sm">
                Night-time LAmax
              </Text>
              <Text size="xs" c="dimmed">
                LAmax for statutory night (23:00–07:00 local; 07:00:00 is daytime). All
                night samples are shown on the chart; wind ≥ {WEATHER_DISCOUNT.windSpeedMs}{" "}
                m/s or rain {">"} {WEATHER_DISCOUNT.rainfallMm} mm in{" "}
                {WEATHER_DISCOUNT.minConcurrentRainIntervals}+ consecutive intervals are
                omitted from peak
                rankings and from night-time LAFmax in the daily summary.
                Choose LAmax display options (45 dB line and −15 / −30 overlays) under{" "}
                <strong>Output graphs</strong>
                in the sidebar.
              </Text>
            </div>
            <div {...exportSectionProps("Night-time LAmax", 5)}>{nightLamaxPlot}</div>
          </Stack>
        </Card>
      </Stack>
    </Stack>
  );
});

export default AnalysisChartsGrid;
