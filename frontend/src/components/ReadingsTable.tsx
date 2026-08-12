import { Badge, Checkbox, ScrollArea, Table, Text } from "@mantine/core";
import type { NoiseReadingOut, WeatherReadingOut } from "../types/api";
import { formatLoggerTimestamp } from "./chartTheme";
import {
  WEATHER_DISCOUNT,
  rainRunDiscountFlags,
  isWeatherDiscountInterval,
  readingAnalysisStatusLabel,
} from "./chartTheme";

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
  const aligned =
    weatherAligned &&
    weatherAligned.length === readings.length &&
    readings.length > 0;
  const rainFlags = aligned ? rainRunDiscountFlags(weatherAligned) : [];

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
            const w = aligned ? weatherAligned[i] : undefined;
            const rainRun = Boolean(rainFlags[i]);
            const weatherExcluded =
              !r.excluded && isWeatherDiscountInterval(w, rainRun);
            const windRainHighlight = weatherExcluded;
            return (
              <Table.Tr
                key={r.id}
                opacity={
                  readingAnalysisStatusLabel(r, w, rainRun) === "Excluded" ? 0.55 : 1
                }
                style={{
                  backgroundColor: windRainHighlight
                    ? WEATHER_DISCOUNT.rowHighlight
                    : undefined,
                }}
              >
                <Table.Td>
                  <Text size="sm">{formatLoggerTimestamp(r.ts)}</Text>
                </Table.Td>
                <Table.Td>{r.db_level.toFixed(1)}</Table.Td>
                <Table.Td>
                  {readingAnalysisStatusLabel(r, w, rainRun) === "Excluded" ? (
                    <Badge color={r.excluded ? "gray" : "cyan"} variant="light">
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
