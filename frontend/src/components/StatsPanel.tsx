import { Group, Paper, Stack, Text } from "@mantine/core";
import type { AcousticStats } from "../types/api";

interface Props {
  stats: AcousticStats;
}

function fmt(v: number | null | undefined, suffix = " dB") {
  if (v === null || v === undefined || Number.isNaN(v)) return "\u2014";
  return `${v.toFixed(1)}${suffix}`;
}

export default function StatsPanel({ stats }: Props) {
  const items: { label: string; value: string; hint?: string }[] = [
    { label: "L\u2090eq", value: fmt(stats.laeq), hint: "Energy-averaged" },
    { label: "LA\u2081\u2080", value: fmt(stats.la10), hint: "Exceeded 10% of time" },
    { label: "LA\u2089\u2080", value: fmt(stats.la90), hint: "Exceeded 90% of time" },
    { label: "L\u2098\u2090\u2093", value: fmt(stats.lmax) },
    { label: "L\u2098\u1D62\u2099", value: fmt(stats.lmin) },
    {
      label: "Samples",
      value: `${stats.count_included} in / ${stats.count_excluded} out`,
      hint: "Included vs excluded",
    },
  ];

  return (
    <Paper withBorder radius="md" p="md">
      <Group gap="xl" wrap="wrap">
        {items.map((it) => (
          <Stack key={it.label} gap={2}>
            <Text size="xs" c="dimmed">
              {it.label}
            </Text>
            <Text fw={600} size="lg">
              {it.value}
            </Text>
            {it.hint && (
              <Text size="xs" c="dimmed">
                {it.hint}
              </Text>
            )}
          </Stack>
        ))}
      </Group>
    </Paper>
  );
}
