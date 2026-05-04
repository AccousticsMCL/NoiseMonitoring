import {
  Alert,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  Group,
  Loader,
  Stack,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { IconAlertTriangle, IconArrowLeft } from "@tabler/icons-react";
import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";

import AnalysisChartsGrid, {
  ANALYSIS_CHART_PLOT_HEIGHT,
} from "../components/AnalysisChartsGrid";
import DailySummaryTable from "../components/DailySummaryTable";
import NightLamaxChart from "../components/NightLamaxChart";
import NoiseChart from "../components/NoiseChart";
import NoiseWeatherChart from "../components/NoiseWeatherChart";
import ReadingsTable from "../components/ReadingsTable";
import StatsPanel from "../components/StatsPanel";
import WindRainChart from "../components/WindRainChart";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";
import { api } from "../api/client";
import type { LocationData, NoiseReadingOut } from "../types/api";

function locationQueryKey(id: string) {
  return ["location", id] as const;
}

export default function AnalysisPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const qc = useQueryClient();
  const { chart1Hidden, chart2Hidden } = useAnalysisChartFilters();

  const project = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject(projectId!),
    enabled: !!projectId,
  });

  const locationIds = project.data?.locations.map((l) => l.id) ?? [];
  const locationQueries = useQueries({
    queries: locationIds.map((id) => ({
      queryKey: locationQueryKey(id),
      queryFn: () => api.getLocationData(id),
      enabled: !!project.data,
    })),
  });

  const toggle = useMutation({
    mutationFn: async ({
      reading,
      locationId,
    }: {
      reading: NoiseReadingOut;
      locationId: string;
    }) => {
      await api.setExcluded(reading.id, !reading.excluded);
      return { locationId, readingId: reading.id, excluded: !reading.excluded };
    },
    onMutate: async ({ reading, locationId }) => {
      await qc.cancelQueries({ queryKey: locationQueryKey(locationId) });
      const previous = qc.getQueryData<LocationData>(locationQueryKey(locationId));
      if (previous) {
        qc.setQueryData<LocationData>(locationQueryKey(locationId), {
          ...previous,
          noise: previous.noise.map((r) =>
            r.id === reading.id ? { ...r, excluded: !r.excluded } : r
          ),
        });
      }
      return { previous, locationId };
    },
    onError: (err: Error, _vars, ctx) => {
      if (ctx?.previous)
        qc.setQueryData(locationQueryKey(ctx.locationId), ctx.previous);
      notifications.show({
        title: "Could not update",
        message: err.message,
        color: "red",
      });
    },
    onSettled: (_res, _err, vars) => {
      qc.invalidateQueries({ queryKey: locationQueryKey(vars.locationId) });
    },
  });

  const defaultTab = useMemo(
    () => project.data?.locations[0]?.id ?? null,
    [project.data]
  );

  if (project.isLoading) return <Loader />;
  if (project.error)
    return (
      <Alert color="red" icon={<IconAlertTriangle />}>
        {(project.error as Error).message}
      </Alert>
    );
  if (!project.data) return null;

  return (
    <Stack gap="md">
      <Breadcrumbs>
        <Link to="/projects">
          <Group gap={4} align="center">
            <IconArrowLeft size={14} />
            <Text size="sm">Projects</Text>
          </Group>
        </Link>
        <Text size="sm">{project.data.name}</Text>
      </Breadcrumbs>

      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>{project.data.name}</Title>
          <Text c="dimmed">
            Survey date: {project.data.date_recorded} &middot;{" "}
            {project.data.num_locations} location
            {project.data.num_locations === 1 ? "" : "s"}
          </Text>
        </div>
        <Button variant="light" component={Link} to="/">
          New project
        </Button>
      </Group>

      {defaultTab && (
        <Tabs defaultValue={defaultTab} keepMounted={false}>
          <Tabs.List>
            {project.data.locations.map((loc) => (
              <Tabs.Tab key={loc.id} value={loc.id}>
                <Group gap="xs">
                  <Badge variant="light" size="sm">
                    {loc.index}
                  </Badge>
                  <Text size="sm">{loc.label}</Text>
                </Group>
              </Tabs.Tab>
            ))}
          </Tabs.List>

          {project.data.locations.map((loc, i) => {
            const q = locationQueries[i];
            return (
              <Tabs.Panel key={loc.id} value={loc.id} pt="md">
                {q?.isLoading && <Loader />}
                {q?.error && (
                  <Alert color="red" icon={<IconAlertTriangle />}>
                    {(q.error as Error).message}
                  </Alert>
                )}
                {q?.data && (
                  <Stack gap="md">
                    <StatsPanel stats={q.data.stats} />

                    <AnalysisChartsGrid
                      locationLabel={loc.label}
                      noiseOnlyPlot={
                        <NoiseChart
                          readings={q.data.noise}
                          weatherAligned={q.data.weather_aligned}
                          hiddenMetrics={chart1Hidden}
                          chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
                          plotExportBasename={`${loc.label}-graph1-noise`}
                          onTogglePoint={(reading) =>
                            toggle.mutate({ reading, locationId: loc.id })
                          }
                        />
                      }
                      noiseWeatherPlot={
                        <NoiseWeatherChart
                          noise={q.data.noise}
                          weather={q.data.weather_aligned}
                          hiddenMetrics={chart2Hidden}
                          chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
                          plotExportBasename={`${loc.label}-graph2-noise-weather`}
                          onTogglePoint={(reading) =>
                            toggle.mutate({ reading, locationId: loc.id })
                          }
                        />
                      }
                      windRainPlot={
                        <WindRainChart
                          weather={q.data.weather_aligned}
                          chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
                          plotExportBasename={`${loc.label}-graph3-wind-rain`}
                        />
                      }
                      nightLamaxPlot={
                        <NightLamaxChart
                          readings={q.data.noise}
                          weatherAligned={q.data.weather_aligned}
                          chartHeight={ANALYSIS_CHART_PLOT_HEIGHT}
                          exportFileBase={loc.label}
                          onTogglePoint={(reading) =>
                            toggle.mutate({ reading, locationId: loc.id })
                          }
                        />
                      }
                    />

                    <DailySummaryTable rows={q.data.daily_summary ?? []} />

                    <Card withBorder radius="md" p="md">
                      <Stack gap="sm">
                        <Text fw={600}>Readings</Text>
                        <Text size="sm" c="dimmed">
                          Tick a row (or click a noise trace on graphs 1, 2, or 4)
                          to exclude a reading from the statistics and graphs.
                        </Text>
                        <ReadingsTable
                          readings={q.data.noise}
                          weatherAligned={q.data.weather_aligned}
                          onToggle={(reading) =>
                            toggle.mutate({ reading, locationId: loc.id })
                          }
                        />
                      </Stack>
                    </Card>
                  </Stack>
                )}
              </Tabs.Panel>
            );
          })}
        </Tabs>
      )}
    </Stack>
  );
}
