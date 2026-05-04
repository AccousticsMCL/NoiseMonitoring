import { Divider, Select, Stack, Text } from "@mantine/core";

import type { NoiseMetricFilterId } from "./noiseSeries";
import NoiseSeriesHideMultiSelect from "./NoiseSeriesHideMultiSelect";
import type { NightInternalRefGraphValue } from "./chartTheme";
import { useAnalysisChartFilters } from "../contexts/AnalysisChartFiltersContext";

type LamaxOverlayToken = "both" | "15" | "30" | "none";

function overlayTokenFromBools(p15: boolean, p30: boolean): LamaxOverlayToken {
  if (p15 && p30) return "both";
  if (p15) return "15";
  if (p30) return "30";
  return "none";
}

function encodeLamaxDisplay(
  ref: NightInternalRefGraphValue,
  p15: boolean,
  p30: boolean,
): string {
  const r = ref === "internal45" ? "i45" : "none";
  return `${r}:${overlayTokenFromBools(p15, p30)}`;
}

function decodeLamaxDisplay(v: string): {
  nightInternalRef: NightInternalRefGraphValue;
  show15: boolean;
  show30: boolean;
} {
  const [refPart, overPart] = v.split(":");
  const nightInternalRef: NightInternalRefGraphValue =
    refPart === "i45" ? "internal45" : "none";
  let show15 = false;
  let show30 = false;
  switch (overPart as LamaxOverlayToken) {
    case "both":
      show15 = true;
      show30 = true;
      break;
    case "15":
      show15 = true;
      break;
    case "30":
      show30 = true;
      break;
    default:
      break;
  }
  return { nightInternalRef, show15, show30 };
}

const LAMAX_DISPLAY_OPTIONS: { value: string; label: string }[] = [
  {
    value: "none:both",
    label: "No 45 dB line · LAmax −15 & −30 overlays (graph 4)",
  },
  {
    value: "none:15",
    label: "No 45 dB line · LAmax −15 overlay only",
  },
  {
    value: "none:30",
    label: "No 45 dB line · LAmax −30 overlay only",
  },
  {
    value: "none:none",
    label: "No 45 dB line · no subtracted-level overlays",
  },
  {
    value: "i45:both",
    label: "45 dB internal line (graphs 1–2–4) · −15 & −30 overlays",
  },
  {
    value: "i45:15",
    label: "45 dB internal line · −15 overlay only",
  },
  {
    value: "i45:30",
    label: "45 dB internal line · −30 overlay only",
  },
  {
    value: "i45:none",
    label: "45 dB internal line · no overlays",
  },
];

export default function NavbarAnalysisChartFilters() {
  const {
    sidebarFiltersVisible,
    chart1Hidden,
    chart2Hidden,
    setChart1Hidden,
    setChart2Hidden,
    nightInternalRef,
    setNightInternalRef,
    showNightLamaxMinus15,
    setShowNightLamaxMinus15,
    showNightLamaxMinus30,
    setShowNightLamaxMinus30,
  } = useAnalysisChartFilters();

  if (!sidebarFiltersVisible) return null;

  return (
    <>
      <Divider my="sm" />
      <Text size="xs" fw={600} c="dimmed" tt="uppercase" mb={4}>
        Output graphs
      </Text>
      <Stack gap="sm">
        <NoiseSeriesHideMultiSelect
          label="Graph 1 — hide metrics"
          description="Sound pressure level only."
          value={chart1Hidden}
          onChange={(ids) => setChart1Hidden(ids as NoiseMetricFilterId[])}
          mb={0}
        />
        <NoiseSeriesHideMultiSelect
          label="Graph 2 — hide metrics"
          description="Sound + meteorology."
          value={chart2Hidden}
          onChange={(ids) => setChart2Hidden(ids as NoiseMetricFilterId[])}
          mb={0}
        />
        <Select
          label="LAmax display (graphs 1–4)"
          description="Sets the optional 45 dB internal reference on graphs 1, 2, and 4, and the LAmax −15 / −30 subtracted-level overlays on graph 4 (plus matching table / export columns when overlays are on). Measured LAmax stays as turquoise bars on graph 4."
          data={LAMAX_DISPLAY_OPTIONS}
          value={encodeLamaxDisplay(
            nightInternalRef,
            showNightLamaxMinus15,
            showNightLamaxMinus30,
          )}
          onChange={(v) => {
            if (!v) return;
            const { nightInternalRef: ref, show15, show30 } =
              decodeLamaxDisplay(v);
            setNightInternalRef(ref);
            setShowNightLamaxMinus15(show15);
            setShowNightLamaxMinus30(show30);
          }}
          clearable={false}
        />
        <Text size="xs" c="dimmed">
          Graph 3: wind and rain only.
        </Text>
      </Stack>
    </>
  );
}
