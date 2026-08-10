import {
  Alert,
  Button,
  Card,
  Group,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { DatePickerInput, DatesProvider } from "@mantine/dates";
import { type FileWithPath } from "@mantine/dropzone";
import { notifications } from "@mantine/notifications";
import { useMutation } from "@tanstack/react-query";
import { IconAlertTriangle, IconCloudRain } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import DataFileDropzone from "../components/DataFileDropzone";
import LocationUploader, {
  type LocationUploaderValue,
} from "../components/LocationUploader";
import { api } from "../api/client";

function formatDate(d: Date | null): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function parsePickerDate(v: Date | string | null): Date | null {
  if (v == null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  // Prefer ISO YYYY-MM-DD from Mantine; avoid locale string parsing.
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export default function LandingPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [date, setDate] = useState<Date | null>(new Date());
  const [numLocations, setNumLocations] = useState<number>(1);
  const [locations, setLocations] = useState<LocationUploaderValue[]>([
    { label: "", file: null },
  ]);
  const [weatherFile, setWeatherFile] = useState<FileWithPath | null>(null);

  const setNum = (n: number) => {
    setNumLocations(n);
    setLocations((prev) => {
      const next = [...prev];
      if (n > next.length) {
        for (let i = next.length; i < n; i += 1) next.push({ label: "", file: null });
      } else if (n < next.length) {
        next.length = n;
      }
      return next;
    });
  };

  const canSubmit = useMemo(() => {
    if (!name.trim() || !formatDate(date)) return false;
    if (!weatherFile) return false;
    if (locations.length !== numLocations) return false;
    return locations.every((l) => l.file !== null);
  }, [name, date, weatherFile, locations, numLocations]);

  const missingRequirements = useMemo(() => {
    const missing: string[] = [];
    if (!name.trim()) missing.push("project name");
    if (!formatDate(date)) missing.push("survey date");
    locations.forEach((l, i) => {
      if (!l.file) missing.push(`noise file for Location ${i + 1}`);
    });
    if (!weatherFile) missing.push("weather file");
    return missing;
  }, [name, date, weatherFile, locations]);

  const create = useMutation({
    mutationFn: () =>
      api.createProject({
        name: name.trim(),
        dateRecorded: formatDate(date)!,
        locations: locations.map((l, i) => ({
          index: i + 1,
          label: l.label.trim() || `Location ${i + 1}`,
        })),
        noiseFiles: locations.map((l) => l.file!) as File[],
        weatherFile: weatherFile!,
      }),
    onSuccess: (project) => {
      notifications.show({
        title: "Project created",
        message: `${project.name} \u2013 ${project.locations.length} location(s) ingested.`,
        color: "teal",
      });
      navigate(`/projects/${project.id}`);
    },
    onError: (err: Error) => {
      notifications.show({
        title: "Could not create project",
        message: err.message,
        color: "red",
        autoClose: 8000,
      });
    },
  });

  return (
    <DatesProvider settings={{ consistentWeeks: true }}>
      <Stack gap="lg" maw={1100} mx="auto">
        <div>
          <Title order={2}>New noise monitoring project</Title>
          <Text c="dimmed" mt={4}>
            Upload 15-minute noise data for each location plus a weather series for the
            whole project (typically 1-minute samples; 10- or 15-minute exports are also
            accepted).
          </Text>
        </div>

        <Card withBorder radius="md" p="lg">
          <Stack gap="md">
            <SimpleGrid cols={{ base: 1, sm: 3 }}>
              <TextInput
                label="Project name"
                placeholder="e.g. Clonkeen wind farm EIA"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                required
              />
              <DatePickerInput
                label="Survey date"
                value={date}
                onChange={(v) => setDate(parsePickerDate(v))}
                valueFormat="DD MMM YYYY"
                required
              />
              <Select
                label="Number of noise monitoring locations"
                data={Array.from({ length: 10 }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                }))}
                value={String(numLocations)}
                onChange={(v) => setNum(v ? Number(v) : 1)}
                allowDeselect={false}
              />
            </SimpleGrid>

            {!canSubmit && missingRequirements.length > 0 && (
              <Alert color="gray" variant="light">
                Still needed before you can create: {missingRequirements.join(", ")}.
                Scroll to the dashed boxes below to attach the noise and weather files.
              </Alert>
            )}

            <SimpleGrid cols={{ base: 1, md: 2 }}>
              {locations.map((v, i) => (
                <LocationUploader
                  key={i}
                  index={i + 1}
                  value={v}
                  onChange={(nv) =>
                    setLocations((prev) => prev.map((p, idx) => (idx === i ? nv : p)))
                  }
                />
              ))}
            </SimpleGrid>

            <Paper withBorder p="md" radius="md">
              <Stack gap="sm">
                <Group gap="xs">
                  <IconCloudRain size={20} />
                  <Text fw={600}>Weather file (shared for all locations)</Text>
                </Group>
                <DataFileDropzone
                  file={weatherFile}
                  onFileChange={setWeatherFile}
                  idleIcon={<IconCloudRain size={32} />}
                  idlePrimary="Drop the weather CSV/XLSX here (1-min preferred; wind speed + rainfall)"
                  fileKindLabel="weather"
                />
              </Stack>
            </Paper>

            {create.isError && (
              <Alert color="red" icon={<IconAlertTriangle />}>
                {(create.error as Error)?.message}
              </Alert>
            )}

            <Group justify="flex-end" align="center">
              {!canSubmit && (
                <Text size="sm" c="dimmed">
                  Still needed: {missingRequirements.join(", ")}
                </Text>
              )}
              <Button
                onClick={() => create.mutate()}
                loading={create.isPending}
                disabled={!canSubmit}
                size="md"
              >
                Create project &amp; analyse
              </Button>
            </Group>
          </Stack>
        </Card>
      </Stack>
    </DatesProvider>
  );
}
