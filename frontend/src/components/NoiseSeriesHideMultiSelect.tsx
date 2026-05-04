import { MultiSelect } from "@mantine/core";
import { NOISE_METRIC_FILTER_OPTIONS } from "./noiseSeries";

interface Props {
  value: string[];
  onChange: (hiddenIds: string[]) => void;
  label?: string;
  description?: string;
  mb?: number | string;
}

/** Omit selected metrics entirely from the noise traces (charts 1 & 2). */
export default function NoiseSeriesHideMultiSelect({
  value,
  onChange,
  label = "Hide parameters",
  description = "Chosen parameters are removed from this chart.",
  mb = "sm",
}: Props) {
  return (
    <MultiSelect
      label={label}
      placeholder="Show all metrics"
      description={description}
      data={NOISE_METRIC_FILTER_OPTIONS}
      value={value}
      onChange={onChange}
      clearable
      searchable={false}
      maxDropdownHeight={220}
      mb={mb}
      size="sm"
    />
  );
}
