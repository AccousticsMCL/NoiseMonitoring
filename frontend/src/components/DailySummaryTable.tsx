import { Badge, Group, Paper, Stack, Table, Text, Title } from "@mantine/core";
import type { PeriodStatsOut } from "../types/api";
import { MCL_BRAND } from "./chartTheme";

interface Props {
  rows: PeriodStatsOut[];
  /** When true, omit outer Paper wrapper (parent supplies layout). */
  embedded?: boolean;
}

function fmt(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "\u2014";
  return v.toFixed(1);
}

function formatDate(iso: string): string {
  // Render as DD/MM/YYYY to match the Excel sheet style.
  const [y, m, d] = iso.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return iso;
}

export default function DailySummaryTable({ rows, embedded = false }: Props) {
  const day = rows.filter((r) => r.period === "day");
  const night = rows.filter((r) => r.period === "night");

  // Decide which optional columns to show (only when at least one row has it).
  const showLA10 = rows.some((r) => r.la10 !== null && r.la10 !== undefined);
  const showLmin = rows.some((r) => r.lmin !== null && r.lmin !== undefined);

  const headerCells = ["Date", "LAeq", "LAF90"];
  if (showLA10) headerCells.push("LA10");
  headerCells.push("LAFmax");
  if (showLmin) headerCells.push("LAFmin");
  headerCells.push("Samples");

  const renderRow = (r: PeriodStatsOut) => (
    <Table.Tr key={`${r.period}-${r.date}`}>
      <Table.Td>
        <Text size="sm" fw={500}>
          {formatDate(r.date)}
        </Text>
      </Table.Td>
      <Table.Td ta="right">{fmt(r.laeq)}</Table.Td>
      <Table.Td ta="right">{fmt(r.la90)}</Table.Td>
      {showLA10 && <Table.Td ta="right">{fmt(r.la10)}</Table.Td>}
      <Table.Td ta="right">{fmt(r.lmax)}</Table.Td>
      {showLmin && <Table.Td ta="right">{fmt(r.lmin)}</Table.Td>}
      <Table.Td ta="right">
        <Text size="xs" c="dimmed">
          {r.count}
        </Text>
      </Table.Td>
    </Table.Tr>
  );

  const Section = ({
    label,
    color,
    items,
  }: {
    label: string;
    color: string;
    items: PeriodStatsOut[];
  }) => {
    if (items.length === 0) return null;
    return (
      <>
        <Table.Tr style={{ background: MCL_BRAND.surfaceTint }}>
          <Table.Th colSpan={headerCells.length}>
            <Group gap="xs">
              <Badge color={color} variant="light" size="sm">
                {label}
              </Badge>
              <Text size="xs" c="dimmed">
                {label === "Daytime"
                  ? "07:00 \u2013 23:00"
                  : "23:00 \u2013 07:00"}
              </Text>
            </Group>
          </Table.Th>
        </Table.Tr>
        {items.map(renderRow)}
      </>
    );
  };

  const content = (
    <Stack gap="sm">
      {!embedded ? (
        <Group justify="space-between" align="flex-end">
          <div>
            <Title order={5}>Daily summary</Title>
            <Text size="xs" c="dimmed">
              Sound pressure level (dB re 20\u00B5Pa). Values exclude manual
              exclusions and weather-discounted intervals. Daytime is 07:00–23:00
              local; night-time is 23:00–07:00 (morning segment ends before
              07:00:00; 07:00:00 is daytime).
            </Text>
          </div>
        </Group>
      ) : (
        <div>
          <Text fw={600} size="sm">
            Daily summary
          </Text>
          <Text size="xs" c="dimmed">
            Per-day daytime (07:00–23:00) and night-time (23:00–07:00) levels.
          </Text>
        </div>
      )}

      <Table
          striped
          highlightOnHover
          withTableBorder
          withColumnBorders
          stickyHeader
          verticalSpacing="xs"
          horizontalSpacing="md"
          fz="sm"
        >
          <Table.Thead>
            <Table.Tr>
              {headerCells.map((c, i) => (
                <Table.Th key={c} ta={i === 0 ? "left" : "right"}>
                  {c}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Section label="Daytime" color="cyan" items={day} />
            <Section label="Night-time" color="teal" items={night} />
          </Table.Tbody>
        </Table>

      {rows.length === 0 && (
        <Text size="sm" c="dimmed">
          No daytime or night-time periods within the data range yet.
        </Text>
      )}
    </Stack>
  );

  if (embedded) return content;

  return (
    <Paper withBorder radius="md" p="md">
      {content}
    </Paper>
  );
}
