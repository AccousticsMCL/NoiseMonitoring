import { Badge, Checkbox, ScrollArea, Table, Text } from "@mantine/core";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { WEATHER_DISCOUNT, isWeatherDiscountInterval } from "./chartTheme";

interface Props {
  readings: NoiseReadingOut[];
  /** Parallel to readings (aligned weather), when available. */
  weatherAligned?: WeatherReadingOut[];
  onToggle: (reading: NoiseReadingOut) => void;
}

export default function ReadingsTable({
  readings,
  weatherAligned,
  onToggle,
}: Props) {
  return (
    <ScrollArea.Autosize mah={420} offsetScrollbars>
      <Table stickyHeader withTableBorder withColumnBorders striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Timestamp</Table.Th>
            <Table.Th>dB</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Exclude</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {readings.map((r, i) => {
            const w = weatherAligned?.[i];
            const windRainHighlight =
              !r.excluded &&
              weatherAligned &&
              weatherAligned.length === readings.length &&
              isWeatherDiscountInterval(w);
            return (
              <Table.Tr
                key={r.id}
                opacity={r.excluded ? 0.55 : 1}
                style={{
                  backgroundColor: windRainHighlight
                    ? WEATHER_DISCOUNT.rowHighlight
                    : undefined,
                }}
              >
                <Table.Td>
                  <Text size="sm">{new Date(r.ts).toLocaleString()}</Text>
                </Table.Td>
                <Table.Td>{r.db_level.toFixed(1)}</Table.Td>
                <Table.Td>
                  {r.excluded ? (
                    <Badge color="gray" variant="light">
                      Excluded
                    </Badge>
                  ) : (
                    <Badge color="teal" variant="light">
                      Included
                    </Badge>
                  )}
                </Table.Td>
                <Table.Td>
                  <Checkbox
                    checked={r.excluded}
                    onChange={() => onToggle(r)}
                    aria-label={`Toggle exclusion for ${r.ts}`}
                  />
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </ScrollArea.Autosize>
  );
}
